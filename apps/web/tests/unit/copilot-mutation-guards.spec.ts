import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MockLlmGateway, PayloadLlmNaoAutorizadoError } from "../../lib/copilot/llm-gateway.js";
import { createLlmGateway } from "../../lib/copilot/gateway-factory.js";
import { buildContextPack, toLlmPayload } from "../../lib/copilot/context-pack.js";
import { redactContextRecord, ForbiddenFieldError } from "../../lib/copilot/redact-context.js";
import type { RetrieverResult } from "../../lib/copilot/types.js";

/**
 * Guardas de mutação do Copiloto (Inc 4): se RBAC, redação ou filtro de
 * escopo forem removidos do código de produção, estes testes falham — não
 * é possível "passar" com um dublê local.
 */
const ROOT = join(import.meta.dirname, "../../lib/copilot");

const fonte = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("mutação — retriever e orquestrador", () => {
  it("generic.ts chama decide() ANTES de await queryView no retriever", () => {
    const src = fonte("retrievers/generic.ts");
    const fn = src.slice(src.indexOf("export async function resolveGenericRetriever"));
    const decideAt = fn.indexOf("decide(principal");
    const queryAt = fn.indexOf("await queryView");
    expect(decideAt).toBeGreaterThan(0);
    expect(queryAt).toBeGreaterThan(decideAt);
  });

  it("validation_raw exige device.raw_output.read no registry", () => {
    expect(fonte("registry.ts")).toMatch(
      /validation_raw:[\s\S]*rbacAction:\s*"device\.raw_output\.read"/,
    );
  });

  it("fase 1 do orquestrador corre sob withScope", () => {
    const src = fonte("orchestrate.ts");
    expect(src).toMatch(/return withScope\(sql, scope,/);
    expect(src).toMatch(/decide\(principal,\s*"copilot\.query"\)/);
    expect(src).toMatch(/toLlmPayload\(/);
  });

  it("toLlmPayload não inclui permission nem facts", () => {
    expect(fonte("context-pack.ts")).toMatch(/chunks\.filter\(\(c\) => c\.freshness !== "unavailable"\)/);
    expect(fonte("context-pack.ts")).not.toMatch(/permission:/);
  });
});

describe("mutação — redação de produção", () => {
  it("vault_path e password abortam (não usam allowlist de teste)", () => {
    expect(() => redactContextRecord({ vault_path: "netops/x" })).toThrow(ForbiddenFieldError);
    expect(() => redactContextRecord({ password: "x" })).toThrow(ForbiddenFieldError);
  });
});

describe("mutação — fábrica LLM", () => {
  it("createLlmGateway sem chave devolve mock (CI)", () => {
    const prevA = process.env.NETOPS_LLM_API_KEY;
    const prevB = process.env.COPILOT_LLM_API_KEY;
    delete process.env.NETOPS_LLM_API_KEY;
    delete process.env.COPILOT_LLM_API_KEY;
    const gw = createLlmGateway();
    expect(gw.name).toBe("mock");
    expect(gw).toBeInstanceOf(MockLlmGateway);
    if (prevA !== undefined) process.env.NETOPS_LLM_API_KEY = prevA;
    if (prevB !== undefined) process.env.COPILOT_LLM_API_KEY = prevB;
  });
});

describe("mutação — MockLlmGateway recusa envelope extra", () => {
  const gw = new MockLlmGateway();

  it("chave facts no payload é recusada", async () => {
    await expect(
      gw.complete({
        question: "q",
        correlationId: "c",
        chunks: [],
        unavailable: [],
        facts: [{ text: "vazou" }],
      } as never),
    ).rejects.toBeInstanceOf(PayloadLlmNaoAutorizadoError);
  });

  it("toLlmPayload omite chunks >7 dias do mock", () => {
    const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const results: RetrieverResult[] = [
      {
        domain: "device",
        facts: [
          {
            text: "histórico",
            permission: "device.read",
            source: { type: "device", id: "d1", correlationId: null, timestamp: old },
          },
        ],
        sources: [{ type: "device", id: "d1", correlationId: null, timestamp: old }],
        unavailable: [
          { domain: "device", reason: "stale_data", message: "mais de 7 dias" },
        ],
      },
    ];
    const pack = buildContextPack("status?", "corr", results);
    expect(pack.facts).toHaveLength(1);
    const payload = toLlmPayload(pack);
    expect(payload.chunks).toEqual([]);
    expect(payload.unavailable.some((u) => u.reason === "stale_data")).toBe(true);
    expect(Object.keys(payload).sort()).toEqual(
      ["chunks", "correlationId", "question", "unavailable"].sort(),
    );
  });
});
