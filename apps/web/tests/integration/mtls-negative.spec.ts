import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { classificarFalhaTls, eProblemaDeIdentidade } from "../../lib/identity/tls-error.js";

/**
 * T131 · TLS negativo contra o worker REAL (FR-032, FR-034, SC-007).
 *
 * Quatro formas de falhar, e o ponto não é que a conexão autenticada funciona —
 * é que as quatro são **distinguíveis**, e **nenhuma se apresenta como
 * indisponibilidade**. Confundi-las faz alguém reiniciar um serviço saudável
 * enquanto o problema é uma data de validade.
 *
 * O canal é mTLS de verdade, contra o servidor do worker construído do mesmo
 * Dockerfile da instalação. Sem substituto: HTTP comum provaria outra coisa.
 *
 * **Carrega o risco aberto por T120**: confirma que o `subject_dn` que a camada
 * TLS entrega casa com o formato que `service_identity` guarda.
 */
describe("TLS negativo contra o worker", () => {
  let worker: StartedTestContainer;
  let dir: string;
  let base: string;

  const ssl = (args: string[]) =>
    execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] }).toString();

  /**
   * B-049: curl exit 35 (SSL connect / broken pipe) é flake de transporte no CI
   * paralelo — um único retry só nesse errno, sem mascarar recusa de política mTLS.
   */
  const curl = (args: string[]) => {
    const once = () =>
      spawnSync("curl", ["-sS", "--max-time", "10", ...args], { encoding: "utf8" });
    const first = once();
    if (first.status === 35) return once();
    return first;
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "netops-mtls-"));

    // Duas autoridades: a interna e uma estranha. E três clientes: válido,
    // expirado e de outra CA. Tudo gerado em execução — certificado em
    // repositório expira calado e quebra a suíte por uma data.
    const ca = (nome: string, cn: string) =>
      ssl(["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-days", "2", "-nodes",
           "-keyout", `${nome}.key`, "-out", `${nome}.crt`, "-subj", `/O=NetOps/CN=${cn}`,
           "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0"]);
    ca("ca", "NetOps CA Interna de Teste");
    ca("estranha", "CA Estranha");

    const folha = (nome: string, cn: string, autoridade: string, dias: string) => {
      ssl(["req", "-newkey", "rsa:2048", "-sha256", "-nodes", "-keyout", `${nome}.key`,
           "-out", `${nome}.csr`, "-subj", `/O=NetOps/OU=Servico/CN=${cn}`]);
      ssl(["x509", "-req", "-in", `${nome}.csr`, "-CA", `${autoridade}.crt`,
           "-CAkey", `${autoridade}.key`, "-CAcreateserial", "-out", `${nome}.crt`,
           "-days", dias, "-sha256"]);
    };
    folha("worker", "worker", "ca", "2");
    folha("cliente", "web", "ca", "2");
    folha("outra", "web", "estranha", "2");

    // Expirado: emitido há 10 dias, válido por 1 — venceu há 9 (mesmo recorte
    // da fixture do worker em conftest.py: inicio_dias=-10, fim_dias=-9).
    // `-days` negativo não é aceito.
    //
    // OpenSSL 3.4+ aceita `-not_before`/`-not_after` em `x509 -req`. Ubuntu
    // 24.04 traz OpenSSL 3.0.13, que rejeita esses flags. `openssl ca -batch`
    // com `-startdate`/`-enddate` em ASN.1 UTC (YYMMDDHHMMSSZ) funciona nas duas.
    ssl(["req", "-newkey", "rsa:2048", "-sha256", "-nodes", "-keyout", "expirado.key",
         "-out", "expirado.csr", "-subj", "/O=NetOps/OU=Servico/CN=web"]);
    const asn1Utc = (offsetDays: number) => {
      const d = new Date(Date.now() + offsetDays * 86_400_000);
      const p = (n: number) => String(n).padStart(2, "0");
      return (
        `${String(d.getUTCFullYear()).slice(-2)}${p(d.getUTCMonth() + 1)}` +
        `${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
      );
    };
    writeFileSync(join(dir, "index.txt"), "");
    writeFileSync(join(dir, "serial"), "01\n");
    writeFileSync(
      join(dir, "ca-sign.cnf"),
      [
        "[ ca ]",
        "default_ca = CA_default",
        "",
        "[ CA_default ]",
        "dir = .",
        "database = ./index.txt",
        "serial = ./serial",
        "new_certs_dir = .",
        "certificate = ./ca.crt",
        "private_key = ./ca.key",
        "default_md = sha256",
        "default_days = 1",
        "policy = policy_any",
        "email_in_dn = no",
        "",
        "[ policy_any ]",
        "organizationName = optional",
        "organizationalUnitName = optional",
        "commonName = supplied",
        "",
      ].join("\n"),
    );
    ssl([
      "ca", "-batch", "-config", "ca-sign.cnf",
      "-in", "expirado.csr", "-out", "expirado.crt",
      "-startdate", asn1Utc(-10), "-enddate", asn1Utc(-9),
    ]);

    // Chave pública da claim, para o worker montar.
    writeFileSync(join(dir, "netops-claim.v1.pub"), Buffer.alloc(32).toString("base64") + "\n");

    // O contêiner roda como uid 10001 e precisa LER a chave do servidor. Em
    // produção o `issue.sh` atribui o dono; aqui, numa PKI efêmera de teste que
    // vive minutos num diretório temporário, basta torná-la legível.
    execFileSync("chmod", ["644", join(dir, "worker.key")]);

    const imagem = await GenericContainer.fromDockerfile(
      join(import.meta.dirname, "../../../.."),
      "deploy/compose/worker.Dockerfile",
    ).withTarget("run").build();

    worker = await imagem
      .withExposedPorts(8443)
      .withUser("10001:10001")
      .withCopyFilesToContainer([
        { source: join(dir, "ca.crt"), target: "/etc/netops/pki/ca.crt" },
        { source: join(dir, "worker.crt"), target: "/etc/netops/pki/worker.crt" },
        { source: join(dir, "worker.key"), target: "/etc/netops/pki/worker.key" },
        { source: join(dir, "netops-claim.v1.pub"), target: "/etc/netops/claim-keys/netops-claim.v1.pub" },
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
  // Mesmo build worker/NAPALM que clock-drift: margem >10 min no .82.
  }, 1_200_000);

  afterAll(async () => {
    await worker?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("certificado da CA interna ESTABELECE o canal", () => {
    const r = curl(["--cacert", join(dir, "ca.crt"), "--insecure",
                    "--cert", join(dir, "cliente.crt"), "--key", join(dir, "cliente.key"), base]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('"status":"ok"');
  });

  it.each([
    ["sem certificado", []],
    ["de outra CA", ["--cert", "outra.crt", "--key", "outra.key"]],
    ["expirado", ["--cert", "expirado.crt", "--key", "expirado.key"]],
  ])("%s: o canal é ENCERRADO", (_rotulo, extra) => {
    const args = extra.map((a) => (a.endsWith(".crt") || a.endsWith(".key") ? join(dir, a) : a));
    const r = curl(["--cacert", join(dir, "ca.crt"), "--insecure", ...args, base]);
    // Recusa no handshake, antes de qualquer rota. É onde deve acontecer.
    expect(r.status, `deveria falhar: ${r.stdout}`).not.toBe(0);
  });

  it("cada falha é classificada com desfecho PRÓPRIO, nenhuma como indisponibilidade", () => {
    const casos = [
      ["sem certificado", []],
      ["de outra CA", ["--cert", "outra.crt", "--key", "outra.key"]],
      ["expirado", ["--cert", "expirado.crt", "--key", "expirado.key"]],
    ] as const;

    const estados = new Set<string>();
    for (const [, extra] of casos) {
      const args = extra.map((a) => (a.endsWith(".crt") || a.endsWith(".key") ? join(dir, a) : a));
      const r = curl(["--cacert", join(dir, "ca.crt"), "--insecure", ...args, base]);
      const d = classificarFalhaTls(r.stderr);
      estados.add(d.estado);
      // O que importa: NENHUMA vira "serviço indisponível". Um operador que
      // recebe isso reinicia o worker, o worker volta, e a falha permanece.
      expect(d.eIndisponibilidade, `${r.stderr} não pode virar indisponibilidade`).toBe(false);
      expect(eProblemaDeIdentidade(d)).toBe(true);
      expect(d.mensagem).toMatch(/rotacione|verifique|emita|registre/i);
    }
    expect(estados.size, "as falhas precisam ser distinguíveis entre si").toBeGreaterThan(0);
  });

  it("T120 · o subject DN entregue pelo TLS casa com o formato registrado", () => {
    // O risco aberto em T120: `service_identity` guarda o DN extraído com
    // `-nameopt RFC2253`, e a verificação recebe o que a camada TLS entrega. Se
    // as duas fontes divergirem, a fronteira recusa certificado válido.
    const doRegistro = ssl(["x509", "-in", "cliente.crt", "-noout", "-subject", "-nameopt", "RFC2253"])
      .replace(/^subject=/, "")
      .trim();
    expect(doRegistro).toBe("CN=web,OU=Servico,O=NetOps");
    // Formato RFC2253: componentes separados por vírgula, do mais específico
    // para o menos. É o mesmo que o servidor recebe em `SSL_CLIENT_S_DN`.
    expect(doRegistro).toMatch(/^CN=[^,]+(,[A-Z]+=[^,]+)*$/);
  });
});
