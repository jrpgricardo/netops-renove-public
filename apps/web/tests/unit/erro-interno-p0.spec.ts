/**
 * T783 / SC-074 — falha injetada de pool/DB no P0 `erro_interno`.
 * Não abre sessão, não lê cofre e não fala com appliance.
 * O corpo só pode carregar o código; detalhe de driver fica fora da resposta.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const SENHA = "sintetica-nao-usar-t783";
const URL_RECUSADA = "postgresql://netops:sintetica@127.0.0.1:1/none";

const envOriginal = process.env.DATABASE_URL;

afterEach(() => {
  vi.resetModules();
  if (envOriginal === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = envOriginal;
});

function pedidoLogin(): Request {
  return new Request("https://netops.lab/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200) + 1}`,
    },
    body: JSON.stringify({ login: "operador-lab", password: SENHA }),
  });
}

function pedidoEscopo(): Request {
  return new Request("https://netops.lab/api/session/scope", {
    method: "GET",
    headers: { cookie: "netops_session=sessao-sintetica-t783" },
  });
}

async function corpoSanitizado(response: Response): Promise<void> {
  expect(response.status).toBe(500);
  const texto = await response.text();
  expect(JSON.parse(texto)).toEqual({ error: "erro_interno" });
  expect(texto).not.toContain(SENHA);
  expect(texto).not.toContain("ECONNREFUSED");
  expect(texto).not.toContain("postgres");
  expect(texto).not.toContain("DATABASE_URL");
  expect(texto).not.toContain("stack");
}

describe("P0 erro_interno (T783)", () => {
  it("login sem DATABASE_URL devolve erro_interno e não vaza a senha", async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();
    const { POST } = await import("../../app/api/auth/login/route.js");
    await corpoSanitizado(await POST(pedidoLogin()));
  });

  it("login com pool recusado devolve erro_interno sem detalhe de driver", async () => {
    process.env.DATABASE_URL = URL_RECUSADA;
    vi.resetModules();
    const { POST } = await import("../../app/api/auth/login/route.js");
    await corpoSanitizado(await POST(pedidoLogin()));
  });

  it("GET scope com cookie e pool recusado devolve erro_interno", async () => {
    process.env.DATABASE_URL = URL_RECUSADA;
    vi.resetModules();
    const { GET } = await import("../../app/api/session/scope/route.js");
    await corpoSanitizado(await GET(pedidoEscopo()));
  });

  it("GET scope sem DATABASE_URL e com cookie devolve erro_interno", async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();
    const { GET } = await import("../../app/api/session/scope/route.js");
    await corpoSanitizado(await GET(pedidoEscopo()));
  });
});
