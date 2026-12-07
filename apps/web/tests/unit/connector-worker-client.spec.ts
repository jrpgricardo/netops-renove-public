import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:https";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { clienteMtls, CanalDoWorkerError } from "@/lib/connectors/worker-client.js";

/**
 * T324 · O canal da aplicação para o worker, contra um servidor TLS REAL.
 *
 * Não há dublê de HTTP aqui. O segredo da credencial atravessa esta chamada, e
 * um teste que troque o transporte por um objeto falso provaria a orquestração e
 * calaria justamente sobre o que importa: o certificado de cliente ser
 * apresentado, a cadeia ser verificada, e o corpo chegar do outro lado.
 *
 * Os certificados são gerados na execução, com chave efêmera — nenhum material
 * de PKI real entra no repositório nem no processo de teste.
 */
describe("canal mTLS da aplicação para o worker", () => {
  let servidor: Server;
  let porta: number;
  let dir: string;
  let recebido: { corpo: unknown; claim: string | undefined; temCert: boolean } | null = null;
  let resposta: { status: number; corpo: string } = { status: 200, corpo: "" };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "netops-mtls-"));
    // `stdio` silencia o ruído de progresso do openssl, que iria para a saída do teste.
    const openssl = (args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });

    // CA efêmera desta execução.
    openssl(["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-days", "1", "-nodes",
      "-keyout", "ca.key", "-out", "ca.crt", "-subj", "/O=Teste/CN=CA de Teste"]);

    const folha = (nome: string, cn: string) => {
      openssl(["req", "-newkey", "rsa:2048", "-sha256", "-nodes",
        "-keyout", `${nome}.key`, "-out", `${nome}.csr`, "-subj", `/O=Teste/CN=${cn}`]);
      writeFileSync(join(dir, `${nome}.ext`),
        `subjectAltName=DNS:${cn}\nextendedKeyUsage=serverAuth,clientAuth\n`);
      openssl(["x509", "-req", "-in", `${nome}.csr`, "-CA", "ca.crt", "-CAkey", "ca.key",
        "-CAcreateserial", "-out", `${nome}.crt`, "-days", "1", "-sha256",
        "-extfile", `${nome}.ext`]);
    };
    folha("app", "localhost");   // o cliente: a APLICAÇÃO
    folha("worker", "localhost");

    const { readFileSync } = await import("node:fs");
    servidor = createServer(
      {
        cert: readFileSync(join(dir, "worker.crt")),
        key: readFileSync(join(dir, "worker.key")),
        ca: readFileSync(join(dir, "ca.crt")),
        // mTLS de verdade: sem certificado de cliente não há canal.
        requestCert: true,
        rejectUnauthorized: true,
      },
      (req, res) => {
        const partes: Buffer[] = [];
        req.on("data", (c: Buffer) => partes.push(c));
        req.on("end", () => {
          recebido = {
            corpo: JSON.parse(Buffer.concat(partes).toString("utf8")) as unknown,
            claim: req.headers["x-service-claim"] as string | undefined,
            temCert:
              Object.keys(
                (req.socket as unknown as { getPeerCertificate: () => object }).getPeerCertificate(),
              ).length > 0,
          };
          res.writeHead(resposta.status, { "content-type": "application/json" });
          res.end(resposta.corpo);
        });
      },
    );
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    porta = (servidor.address() as { port: number }).port;

    // A aplicação lê o par do diretório de PKI, como no contêiner.
    process.env.MTLS_CERT_DIR = dir;
    process.env.WORKER_CHECK_URL = `https://localhost:${porta}`;
    const { copyFileSync } = await import("node:fs");
    copyFileSync(join(dir, "ca.crt"), join(dir, "ca.crt"));
  });

  afterAll(() => {
    servidor?.close();
    delete process.env.MTLS_CERT_DIR;
    delete process.env.WORKER_CHECK_URL;
  });

  const chamar = () =>
    clienteMtls({
      claim: "claim-assinada",
      kind: "nautobot",
      baseUrl: "https://nautobot.cliente.test",
      segredo: { valor: "valor-efemero", authMethod: "api_token" },
      timeoutMs: 3_000,
    });

  it("apresenta o certificado de CLIENTE e leva a claim no cabeçalho", async () => {
    resposta = {
      status: 200,
      corpo: JSON.stringify({ state: "disponivel", duration_ms: 12, sanitized_error: null }),
    };
    const r = await chamar();
    expect(r).toEqual({ state: "disponivel", durationMs: 12, sanitizedError: null });
    expect(recebido!.temCert).toBe(true);
    expect(recebido!.claim).toBe("claim-assinada");
  });

  it("o segredo vai no CORPO, por este canal e por nenhum outro", async () => {
    resposta = {
      status: 200,
      corpo: JSON.stringify({ state: "disponivel", duration_ms: 1, sanitized_error: null }),
    };
    await chamar();
    const corpo = recebido!.corpo as Record<string, unknown>;
    expect(corpo.secret).toBe("valor-efemero");
    // E não vai mais nada: nem escopo, nem permissão, nem identificador de
    // organização — esses vêm da claim ASSINADA (FR-020, SR-005).
    expect(Object.keys(corpo).sort()).toEqual(["base_url", "kind", "secret", "timeout_ms"]);
  });

  it("401 e 403 do worker viram `identidade_recusada`, não indisponibilidade", async () => {
    for (const status of [401, 403]) {
      resposta = { status, corpo: JSON.stringify({ detail: "x" }) };
      await expect(chamar()).rejects.toMatchObject({ motivo: "identidade_recusada" });
    }
  });

  it("outro status vira `resposta_invalida`", async () => {
    resposta = { status: 500, corpo: "{}" };
    await expect(chamar()).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });

  it("corpo que não é o contrato vira `resposta_invalida`", async () => {
    resposta = { status: 200, corpo: JSON.stringify({ estado: "disponivel" }) };
    await expect(chamar()).rejects.toMatchObject({ motivo: "resposta_invalida" });
    resposta = { status: 200, corpo: "isto não é json" };
    await expect(chamar()).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });

  it("sem worker configurado, recusa — não tenta às cegas", async () => {
    const antes = process.env.WORKER_CHECK_URL;
    delete process.env.WORKER_CHECK_URL;
    await expect(chamar()).rejects.toMatchObject({ motivo: "worker_nao_configurado" });
    process.env.WORKER_CHECK_URL = antes;
  });

  it("diretório de PKI inexistente recusa SEM revelar o caminho", async () => {
    const antes = process.env.MTLS_CERT_DIR;
    process.env.MTLS_CERT_DIR = join(dir, "nao-existe");
    try {
      await chamar();
      throw new Error("aceitou sem material de identidade");
    } catch (e) {
      expect(e).toBeInstanceOf(CanalDoWorkerError);
      // O caminho descreve o layout do contêiner, e uma mensagem de erro não é
      // lugar para topologia de arquivos (SR-014).
      expect((e as Error).message).not.toContain(dir);
    }
    process.env.MTLS_CERT_DIR = antes;
  });

  it("worker inalcançável vira `canal_indisponivel`", async () => {
    const antes = process.env.WORKER_CHECK_URL;
    process.env.WORKER_CHECK_URL = "https://127.0.0.1:1";
    await expect(chamar()).rejects.toMatchObject({ motivo: "canal_indisponivel" });
    process.env.WORKER_CHECK_URL = antes;
  });
});
