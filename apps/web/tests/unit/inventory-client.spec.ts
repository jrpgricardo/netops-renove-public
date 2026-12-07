import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:https";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { clienteInventarioNautobot } from "@/lib/connectors/inventory-client.js";
import { CanalDoWorkerError } from "@/lib/connectors/worker-client.js";

describe("canal mTLS para inventário Nautobot", () => {
  let servidor: Server;
  let porta: number;
  let dir: string;
  let recebido: { corpo: unknown; claim: string | undefined } | null = null;
  let resposta: { status: number; corpo: string } = { status: 200, corpo: "" };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "netops-inv-mtls-"));
    const openssl = (args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });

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
    folha("app", "localhost");
    folha("worker", "localhost");

    const { readFileSync } = await import("node:fs");
    servidor = createServer(
      {
        cert: readFileSync(join(dir, "worker.crt")),
        key: readFileSync(join(dir, "worker.key")),
        ca: readFileSync(join(dir, "ca.crt")),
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
          };
          res.writeHead(resposta.status, { "content-type": "application/json" });
          res.end(resposta.corpo);
        });
      },
    );
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    porta = (servidor.address() as { port: number }).port;

    process.env.MTLS_CERT_DIR = dir;
    process.env.WORKER_CHECK_URL = `https://localhost:${porta}`;
  });

  afterAll(() => {
    servidor?.close();
    delete process.env.MTLS_CERT_DIR;
    delete process.env.WORKER_CHECK_URL;
  });

  const chamar = () =>
    clienteInventarioNautobot({
      claim: "claim-inventario",
      baseUrl: "https://nautobot.cliente.test",
      segredo: { valor: "token-efemero", authMethod: "api_token" },
      timeoutMs: 3_000,
      offset: 0,
      limit: 50,
    });

  it("envia paginação e recebe inventário sanitizado", async () => {
    resposta = {
      status: 200,
      corpo: JSON.stringify({
        count: 2,
        results: [{
          id: "nb-1",
          name: "sw-1",
          serial: "S1",
          primary_ip: "10.0.0.1",
          site: "DC",
          manufacturer: "Cisco",
          model: "C9300",
          status: "active",
        }],
        next_offset: null,
      }),
    };
    const pagina = await chamar();
    expect(pagina.count).toBe(2);
    expect(pagina.results[0]?.name).toBe("sw-1");
    expect(recebido!.claim).toBe("claim-inventario");
    const corpo = recebido!.corpo as Record<string, unknown>;
    expect(corpo.secret).toBe("token-efemero");
    expect(corpo.offset).toBe(0);
    expect(corpo.limit).toBe(50);
  });

  it("status diferente de 200 vira resposta_invalida", async () => {
    resposta = { status: 500, corpo: "{}" };
    await expect(chamar()).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });

  it("sem worker configurado recusa", async () => {
    const antes = process.env.WORKER_CHECK_URL;
    delete process.env.WORKER_CHECK_URL;
    await expect(chamar()).rejects.toBeInstanceOf(CanalDoWorkerError);
    process.env.WORKER_CHECK_URL = antes;
  });
});
