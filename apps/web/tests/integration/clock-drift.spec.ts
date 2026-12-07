import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { classificarDeriva, dentroDaTolerancia } from "../../lib/identity/clock.js";
import { classificarFalhaTls } from "../../lib/identity/tls-error.js";

/**
 * T135 · Deriva de relógio é estado PRÓPRIO, não falha de certificado
 * (FR-034, ADR-0012).
 *
 * A confusão que isto evita é concreta: relógio adiantado produz "certificado
 * ainda não válido", e o operador renovaria um certificado perfeitamente válido
 * enquanto o problema é NTP. As duas causas exigem ações diferentes.
 *
 * O worker real reporta o estado de tempo em `/healthz`, separado de qualquer
 * coisa de certificado.
 */
describe("deriva de relógio no worker", () => {
  let worker: StartedTestContainer;
  let dir: string;
  let base: string;

  const ssl = (args: string[]) =>
    execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] }).toString();

  const consultar = (instante?: number): Record<string, unknown> => {
    const args = ["-sS", "--max-time", "10", "--cacert", join(dir, "ca.crt"), "--insecure",
                  "--cert", join(dir, "cliente.crt"), "--key", join(dir, "cliente.key")];
    if (instante !== undefined) args.push("-H", `x-request-time: ${instante}`);
    args.push(base);
    return JSON.parse(execFileSync("curl", args, { encoding: "utf8" })) as Record<string, unknown>;
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "netops-clock-"));
    ssl(["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-days", "2", "-nodes",
         "-keyout", "ca.key", "-out", "ca.crt", "-subj", "/O=NetOps/CN=CA",
         "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0"]);
    for (const [nome, cn] of [["worker", "worker"], ["cliente", "web"]] as const) {
      ssl(["req", "-newkey", "rsa:2048", "-sha256", "-nodes", "-keyout", `${nome}.key`,
           "-out", `${nome}.csr`, "-subj", `/O=NetOps/OU=Servico/CN=${cn}`]);
      ssl(["x509", "-req", "-in", `${nome}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key",
           "-CAcreateserial", "-out", `${nome}.crt`, "-days", "2", "-sha256"]);
    }
    writeFileSync(join(dir, "netops-claim.v1.pub"), Buffer.alloc(32).toString("base64") + "\n");
    execFileSync("chmod", ["644", join(dir, "worker.key")]);

    const imagem = await GenericContainer.fromDockerfile(
      join(import.meta.dirname, "../../../.."),
      "deploy/compose/worker.Dockerfile",
    ).withTarget("run").build();

    worker = await imagem
      .withExposedPorts(8443)
      .withUser("10001:10001")
      .withCopyContentToContainer([
        { content: readFileSync(join(dir, "ca.crt"), "utf8"), target: "/etc/netops/pki/ca.crt", mode: 0o444 },
        { content: readFileSync(join(dir, "worker.crt"), "utf8"), target: "/etc/netops/pki/worker.crt", mode: 0o444 },
        { content: readFileSync(join(dir, "worker.key"), "utf8"), target: "/etc/netops/pki/worker.key", mode: 0o444 },
        { content: Buffer.alloc(32).toString("base64") + "\n", target: "/etc/netops/claim-keys/netops-claim.v1.pub", mode: 0o444 },
      ])
      .withEnvironment({
        WORKER_TLS_CA: "/etc/netops/pki/ca.crt",
        WORKER_TLS_CERT: "/etc/netops/pki/worker.crt",
        WORKER_TLS_KEY: "/etc/netops/pki/worker.key",
        WORKER_CLAIM_KEYS_DIR: "/etc/netops/claim-keys",
        WORKER_CLAIM_AUDIENCE: "netops-worker:teste",
      })
      .withWaitStrategy(Wait.forLogMessage(/Uvicorn running|Application startup complete/i))
      .start();

    base = `https://${worker.getHost()}:${worker.getMappedPort(8443)}/healthz`;

    // Warm-up mTLS: o Wait por log do Uvicorn libera antes do accept TLS na
    // porta mapeada estar estável — o 1º curl pode falhar com (35) Broken pipe.
    // Mesmo certificado/cliente da suíte; até 10 tentativas com backoff.
    let healthzPronto = false;
    let ultimoErro: unknown;
    for (let tentativa = 1; tentativa <= 10; tentativa++) {
      try {
        const corpo = consultar();
        if (corpo && typeof corpo === "object" && "tempo" in corpo) {
          healthzPronto = true;
          break;
        }
        ultimoErro = new Error("resposta /healthz sem campo tempo");
      } catch (erro) {
        ultimoErro = erro;
      }
      if (tentativa < 10) {
        await new Promise((r) => setTimeout(r, 1000 * tentativa));
      }
    }
    if (!healthzPronto) {
      const detalhe = ultimoErro instanceof Error ? ultimoErro.message : String(ultimoErro);
      throw new Error(`warm-up mTLS /healthz não estabilizou após 10 tentativas: ${detalhe}`);
    }
  // Imagem worker com NAPALM/deps: build local pode passar de 10 min em .82.
  }, 1_200_000);

  // Teardown do worker Docker: margem local (sem hookTimeout global).
  afterAll(async () => {
    await worker?.stop();
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("relógios em acordo: estado SINCRONIZADO", () => {
    const tempo = consultar(Date.now() / 1000)["tempo"] as { estado: string; deriva_s: number };
    expect(tempo.estado).toBe("sincronizado");
    expect(Math.abs(tempo.deriva_s)).toBeLessThan(5);
  });

  it("deriva de 90 s ultrapassa a tolerância e vira estado de TEMPO", () => {
    // A referência é o horário que a contraparte informa. Deslocá-la é o mesmo
    // que o relógio do worker ter derivado.
    const tempo = consultar(Date.now() / 1000 - 90)["tempo"] as { estado: string; detalhe: string };
    expect(tempo.estado).toBe("deriva");
    expect(tempo.detalhe).toMatch(/sincronização de tempo/i);
  });

  it("deriva de 300 s é CRÍTICA e manda corrigir o NTP, não o certificado", () => {
    const tempo = consultar(Date.now() / 1000 - 300)["tempo"] as { estado: string; detalhe: string };
    expect(tempo.estado).toBe("deriva_critica");
    expect(tempo.detalhe).toMatch(/NTP/);
    expect(tempo.detalhe).toMatch(/certificados/);
  });

  it("sem referência, o estado é DESCONHECIDO — nunca 'sincronizado'", () => {
    // Afirmar saúde sem ter medido mostraria verde para algo que ninguém
    // observou.
    const tempo = consultar()["tempo"] as { estado: string };
    expect(tempo.estado).toBe("desconhecido");
  });

  it("o estado de tempo é reportado SEPARADO de qualquer coisa de certificado", () => {
    const corpo = consultar(Date.now() / 1000 - 300);
    expect(corpo).toHaveProperty("tempo");
    // A verificação é sobre os CAMPOS, não sobre o texto: o detalhe da deriva
    // crítica diz "corrija o NTP, não os certificados" — a palavra está lá de
    // propósito, para orientar. O que não pode existir é um campo de estado de
    // certificado misturado ao de tempo, porque aí as duas causas voltariam a
    // ser lidas juntas.
    const campos = Object.keys(corpo);
    for (const proibido of ["certificado", "tls", "cert"]) {
      expect(campos.some((c) => c.toLowerCase().includes(proibido)), `campo ${proibido}`).toBe(false);
    }
    expect(campos.sort()).toEqual(["status", "tempo", "version"]);
  });

  it("a deriva NÃO derruba o canal — o worker responde, e diz que o relógio derivou", () => {
    // O canal mTLS continua de pé: a deriva é informação operacional, não
    // recusa. Tratá-la como falha de canal esconderia a causa atrás do sintoma.
    const corpo = consultar(Date.now() / 1000 - 300);
    expect(corpo["status"]).toBe("ok");
  });

  it("as duas classificações não se confundem: deriva não é falha de TLS", () => {
    const relogio = classificarDeriva(-300);
    const tls = classificarFalhaTls(new Error("certificate is not yet valid"));
    expect(relogio.estado).toBe("deriva_critica");
    expect(dentroDaTolerancia(relogio)).toBe(false);
    // O sintoma de TLS aponta o relógio como suspeito, e o estado de relógio
    // aponta o NTP. Nenhum dos dois manda reemitir certificado às cegas.
    expect(tls.estado).toBe("certificado_ainda_nao_valido");
    expect(tls.eIndisponibilidade).toBe(false);
    expect(tls.mensagem).toMatch(/relógio|NTP/i);
  });
});
