import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Harness do worker para testes de integração (T106, FR-032).
 *
 * Sobe o worker REAL, a partir do mesmo `worker.Dockerfile` que a instalação
 * usa, com uma PKI efêmera emitida em execução. Existe para que os testes da
 * fronteira autenticada (T131, T136) exercitem o processo de verdade em vez de
 * um dublê — a fronteira é o produto aqui, e um dublê provaria o dublê.
 *
 * A PKI é gerada A CADA execução, em diretório temporário, e apagada no `stop`.
 * Nenhum certificado ou chave é versionado, pelo mesmo motivo que `secrets.ts`
 * gera segredos em execução: a Constituição proíbe material sensível em
 * fixture, e material com validade fixa em repositório expira calado e quebra a
 * suíte por uma data.
 *
 * Desde T136 o contêiner sobe um servidor mTLS real, e o harness espera a linha
 * do uvicorn. Quem se conecta de fato são os testes de T131 e T135, que montam
 * a própria PKI — este harness serve a quem precisa do worker de pé sem
 * exercitar o canal.
 */

export type WorkerHarness = {
  container: StartedTestContainer;
  /** Endereço alcançável a partir do host de teste. */
  host: string;
  /** Porta mapeada do listener mTLS (T136). */
  port: number;
  /** Material da CA interna e do cliente, em PEM, para o cliente do teste. */
  pki: { ca: string; clientCert: string; clientKey: string };
  stop: () => Promise<void>;
};

const RAIZ = join(import.meta.dirname, "../../../..");

/** Emite uma CA e um par cliente/servidor efêmeros. Só `openssl`, sem fixture. */
function emitirPkiEfemera(dir: string): { ca: string; clientCert: string; clientKey: string } {
  const ssl = (args: string[]): void => {
    execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "ignore", "pipe"] });
  };

  ssl(["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-days", "1", "-nodes",
       "-keyout", "ca.key", "-out", "ca.crt",
       "-subj", "/O=NetOps/OU=Teste/CN=NetOps CA de Teste",
       "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
       "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);

  for (const [nome, cn] of [["worker", "worker"], ["client", "web"]] as const) {
    ssl(["req", "-newkey", "rsa:2048", "-sha256", "-nodes",
         "-keyout", `${nome}.key`, "-out", `${nome}.csr`,
         "-subj", `/O=NetOps/OU=Teste/CN=${cn}`]);
    ssl(["x509", "-req", "-in", `${nome}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key",
         "-CAcreateserial", "-out", `${nome}.crt`, "-days", "1", "-sha256"]);
  }

  const ler = (f: string): string => readFileSync(join(dir, f), "utf8");
  return { ca: ler("ca.crt"), clientCert: ler("client.crt"), clientKey: ler("client.key") };
}

export async function startWorkerHarness(): Promise<WorkerHarness> {
  const dir = mkdtempSync(join(tmpdir(), "netops-worker-pki-"));
  const pki = emitirPkiEfemera(dir);

  const container = await GenericContainer
    .fromDockerfile(RAIZ, "deploy/compose/worker.Dockerfile")
    .withTarget("run")
    .build()
    .then((imagem) =>
      imagem
        .withExposedPorts(8443)
        // Mesma postura da instalação: não-root, sem capabilities, sistema de
        // arquivos somente leitura. Um harness mais permissivo que a produção
        // provaria uma configuração que ninguém vai rodar.
        .withUser("10001:10001")
        // `withPrivilegedMode()` só LIGA o modo privilegiado — não existe forma
        // de desligá-lo explicitamente, e o padrão já é não privilegiado. Não
        // chamar é a maneira de manter a postura da instalação.
        .withCopyContentToContainer([
          { content: pki.ca, target: "/etc/netops/pki/ca.crt", mode: 0o444 },
          // Chave pública da claim: o worker verifica com ela e não assina nada.
          { content: Buffer.alloc(32).toString("base64") + "\n", target: "/etc/netops/claim-keys/netops-claim.v1.pub", mode: 0o444 },
          { content: readFileSync(join(dir, "worker.crt"), "utf8"), target: "/etc/netops/pki/worker.crt", mode: 0o444 },
          // 0o444 e não 0o400: o contêiner roda como uid 10001, e um arquivo
          // legível só pelo dono (root, no momento da cópia) faria o servidor
          // morrer com "Permission denied" ao carregar a própria chave.
          { content: readFileSync(join(dir, "worker.key"), "utf8"), target: "/etc/netops/pki/worker.key", mode: 0o444 },
        ])
        .withEnvironment({
          WORKER_TLS_CA: "/etc/netops/pki/ca.crt",
          WORKER_TLS_CERT: "/etc/netops/pki/worker.crt",
          WORKER_TLS_KEY: "/etc/netops/pki/worker.key",
          WORKER_CLAIM_KEYS_DIR: "/etc/netops/claim-keys",
          WORKER_CLAIM_AUDIENCE: "netops-worker:harness",
          // NENHUMA variável de banco (FR-019) e NENHUMA de cofre (ADR-0010).
          // A ausência é a propriedade, e T128/T130 a verificam.
        })
        // Desde T136 o contêiner sobe um servidor mTLS de verdade; a mensagem
        // anterior ("pronto (sem servidor: T136)") não existe mais.
        .withWaitStrategy(Wait.forLogMessage(/Uvicorn running|Application startup complete/i))
        .start(),
    );

  return {
    container,
    host: container.getHost(),
    port: container.getMappedPort(8443),
    pki,
    stop: async () => {
      await container.stop();
      // Material criptográfico não sobrevive ao teste que o criou.
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
