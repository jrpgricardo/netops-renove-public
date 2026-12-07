import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import {
  criarClienteAwx,
  montarCorpoLaunch,
  semSegredo,
} from "@/lib/automacao/awx-client.js";
import { AwxClientError } from "@/lib/automacao/awx-types.js";

/** T930/T935 · Cliente AWX contra mock HTTP (sem Compose AWX). */
describe("cliente AWX (mock HTTP)", () => {
  let servidor: Server;
  let porta: number;
  let ultimoCorpo: unknown = null;
  let modo: "ok" | "404" | "503" | "down" = "ok";
  let jobModo: "ok" | "ausente" | "ambiguo" | "down" = "ok";
  let metodos: string[] = [];

  beforeAll(async () => {
    servidor = createServer((req, res) => {
      metodos.push(req.method ?? "");
      if (modo === "down" || (jobModo === "down" && req.url?.startsWith("/api/v2/jobs/"))) {
        req.socket.destroy();
        return;
      }
      const partes: Buffer[] = [];
      req.on("data", (c: Buffer) => partes.push(c));
      req.on("end", () => {
        const texto = Buffer.concat(partes).toString("utf8");
        ultimoCorpo = texto ? JSON.parse(texto) : null;
        if (req.url?.startsWith("/api/v2/jobs/")) {
          if (jobModo === "ausente") {
            res.writeHead(404, { "content-type": "application/json" });
            res.end(JSON.stringify({ detail: "not found" }));
            return;
          }
          if (jobModo === "ambiguo") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ results: [{ id: 1 }, { id: 2 }] }));
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({
            id: 9001,
            extra_vars: { execution_id: "exec-rb", password: "nao-deve-sair" },
          }));
          return;
        }
        if (modo === "404") {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ detail: "not found" }));
          return;
        }
        if (modo === "503") {
          res.writeHead(503, { "content-type": "application/json" });
          res.end(JSON.stringify({ detail: "unavailable" }));
          return;
        }
        if (req.method === "GET") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id: 42, name: "vlan-piloto" }));
          return;
        }
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: 9001, job: 9001 }));
      });
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    porta = (servidor.address() as { port: number }).port;
  });

  afterAll(() => {
    servidor?.close();
  });

  const cliente = () =>
    criarClienteAwx({
      AWX_BASE_URL: `http://127.0.0.1:${porta}`,
      AWX_TOKEN: "token-efemero-teste",
      AWX_TIMEOUT_MS: "2000",
    });

  it("confirma job template catalogado e lança job", async () => {
    modo = "ok";
    const awx = cliente();
    await awx.assertJobTemplateExists("42");
    const r = await awx.launch({
      jobTemplateId: "42",
      extraVars: { vlan_id: 100 },
      deviceSecret: { authMethod: "ssh_password", fields: { password: "segredo-efemero-nunca-persistir" } },
    });
    expect(r).toEqual({ jobId: "9001" });
    expect(ultimoCorpo).toMatchObject({
      extra_vars: { vlan_id: 100 },
      credential_injection: { auth_method: "ssh_password" },
    });
  });

  it("AWX 503 → awx_indisponivel (fail-closed)", async () => {
    modo = "503";
    await expect(cliente().assertJobTemplateExists("42")).rejects.toBeInstanceOf(AwxClientError);
    await expect(cliente().assertJobTemplateExists("42")).rejects.toMatchObject({
      codigo: "awx_indisponivel",
    });
  });

  it("template inexistente → job_template_inexistente", async () => {
    modo = "404";
    await expect(cliente().assertJobTemplateExists("99")).rejects.toMatchObject({
      codigo: "job_template_inexistente",
    });
  });

  it("montarCorpoLaunch isola segredo; semSegredo remove vestígios", () => {
    const corpo = montarCorpoLaunch({
      jobTemplateId: "1",
      extraVars: { vlan_id: 10 },
      deviceSecret: { authMethod: "api_token", fields: { token: "tokensecreto123456" } },
    });
    expect(JSON.stringify(semSegredo(corpo))).not.toMatch(/tokensecreto|credential_injection|secret/i);
    expect(corpo.extra_vars).toEqual({ vlan_id: 10 });
  });

  it("consulta job conhecido, ausência, ambiguidade e indisponibilidade sem POST", async () => {
    modo = "ok";
    jobModo = "ok";
    metodos = [];
    const identificado = await cliente().obterJob?.("9001");
    expect(identificado).toEqual({ tipo: "identificado", id: "9001", executionId: "exec-rb" });
    expect(JSON.stringify(identificado)).not.toMatch(/password|nao-deve-sair/);
    expect(metodos).toEqual(["GET"]);

    jobModo = "ausente";
    await expect(cliente().obterJob?.("9001")).resolves.toEqual({ tipo: "ausente" });

    jobModo = "ambiguo";
    await expect(cliente().obterJob?.("9001")).resolves.toEqual({ tipo: "ambiguo" });

    jobModo = "down";
    metodos = [];
    await expect(cliente().obterJob?.("9001")).rejects.toMatchObject({ codigo: "awx_indisponivel" });
    expect(metodos).not.toContain("POST");
  });

  it("sem AWX_BASE_URL/TOKEN → awx_nao_configurado", async () => {
    await expect(criarClienteAwx({}).assertJobTemplateExists("1")).rejects.toMatchObject({
      codigo: "awx_nao_configurado",
    });
  });
});
