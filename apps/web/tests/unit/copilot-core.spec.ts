import { describe, it, expect } from "vitest";
import { MockLlmGateway } from "../../lib/copilot/llm-gateway.js";
import {
  OpenAiCompatibleGateway,
  providerAceitaReasoningEffort,
  resolveMaxTokens,
  resolveReasoningEffort,
} from "../../lib/copilot/openai-compatible-gateway.js";
import { createLlmGateway } from "../../lib/copilot/gateway-factory.js";
import {
  ForbiddenFieldError,
  redactContextRecord,
  redactContextRecords,
} from "../../lib/copilot/redact-context.js";
import { parseEnvelope, EnvelopeInvalidoError } from "../../lib/copilot/envelope.js";
import { parseCopilotQueryResponse, toEnvelopeUi } from "../../lib/copilot/envelope-ui.js";
import { isCopilotDomain, lookupSource } from "../../lib/copilot/registry.js";

import { classifyIntent } from "../../lib/copilot/intent.js";

describe("classifyIntent", () => {
  it("extrai UUID para entidades", () => {
    const id = "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee";
    const r = classifyIntent(`Dispositivo ${id} está offline`);
    expect(r.entities.deviceId).toBe(id);
    expect(r.domains).toContain("device");
  });

  it("extrai IP como hostOrIp", () => {
    const r = classifyIntent("Por que 192.168.10.5 falhou?");
    expect(r.entities.hostOrIp).toBe("192.168.10.5");
  });

  it("extrai hostname como hostOrIp", () => {
    const r = classifyIntent("Estado do switch lab.renove.local no ambiente");
    expect(r.entities.hostOrIp).toBe("lab.renove.local");
  });

  it("pedido de saída SSH mapeia validation_raw", () => {
    const r = classifyIntent("Mostre a saída bruta SSH da última validação");
    expect(r.domains).toContain("validation_raw");
  });

  it("cai em device quando nenhuma palavra-chave casa", () => {
    const r = classifyIntent("Explique o estado geral");
    expect(r.domains).toEqual(["device"]);
  });

  it("T636 mapeia diff/configuração/oxidized para config_diff", () => {
    expect(classifyIntent("Mostre o diff de configuração do Oxidized").domains).toContain(
      "config_diff",
    );
  });

  it("T636 mapeia job/execução/playbook/awx para automation_job", () => {
    expect(classifyIntent("Status da execução do playbook no AWX").domains).toContain(
      "automation_job",
    );
  });

  it("T636 mapeia incidente/ITSM/causa para incident", () => {
    expect(classifyIntent("Qual a causa do incidente no ITSM?").domains).toContain("incident");
  });

  it("T636 mapeia docs/runbook/documentação para docs", () => {
    expect(classifyIntent("Onde está o runbook da documentação?").domains).toContain("docs");
  });
});

describe("redactRawExcerpt", () => {
  it("mascara password= e trunca a 2048", async () => {
    const { redactRawExcerpt } = await import("../../lib/copilot/redact-context.js");
    const out = redactRawExcerpt(`ok\npassword=abc123\nok`);
    expect(out).toContain("[REDACTED]");
    expect(out).not.toContain("abc123");
    expect(redactRawExcerpt("x".repeat(3000)).length).toBe(2048);
  });
});

describe("MockLlmGateway", () => {
  const gw = new MockLlmGateway();

  it("sem chunks e sem indisponíveis", async () => {
    const r = await gw.complete({ question: "q", correlationId: "c", chunks: [], unavailable: [] });
    expect(r.answer).toContain("Não encontrei registros");
    expect(r.recommendations).toEqual([]);
  });

  it("sem chunks com indisponíveis", async () => {
    const r = await gw.complete({
      question: "q",
      correlationId: "c",
      chunks: [],
      unavailable: [{ domain: "connector", reason: "permission_denied", message: "Sem permissão." }],
    });
    expect(r.answer).toContain("indisponíveis");
    expect(r.recommendations[0]?.text).toContain("connector");
  });

  it("chunks frescos geram inferência de alta confiança", async () => {
    const r = await gw.complete({
      question: "q",
      correlationId: "c",
      chunks: [
        {
          domain: "device",
          sourceId: "dev-1",
          observedAt: new Date().toISOString(),
          freshness: "fresh",
          text: "Dispositivo ativo.",
        },
      ],
      unavailable: [],
    });
    expect(r.inferences[0]?.confidence).toBe("alta");
    expect(r.answer).toContain("Dispositivo");
  });

  it("chunks stale limitam confiança e recomendam cautela", async () => {
    const r = await gw.complete({
      question: "q",
      correlationId: "c",
      chunks: [
        {
          domain: "alert",
          sourceId: "al-1",
          observedAt: "2020-01-01T00:00:00Z",
          freshness: "stale_warning",
          text: "Alerta antigo.",
        },
      ],
      unavailable: [{ domain: "sync", reason: "not_found", message: "Sync ausente." }],
    });
    expect(r.inferences[0]?.text).toContain("desatualizada");
    expect(r.recommendations[0]?.text).toContain("sync");
  });

  it("recusa chave fora do envelope autorizado (facts/permission)", async () => {
    await expect(
      gw.complete({
        question: "q",
        correlationId: "c",
        chunks: [],
        unavailable: [],
        permission: "device.read",
      } as never),
    ).rejects.toMatchObject({ name: "PayloadLlmNaoAutorizadoError" });
  });
});

describe("OpenAiCompatibleGateway", () => {
  it("exige chave no construtor", () => {
    expect(
      () => new OpenAiCompatibleGateway({ baseUrl: "https://example.test", apiKey: "", model: "m" }),
    ).toThrow(/sem_chave/);
  });

  it("complete chama chat/completions e monta inferência", async () => {
    const gw = new OpenAiCompatibleGateway({
      baseUrl: "https://llm.test/v1",
      apiKey: "sk-test",
      model: "m1",
      timeoutMs: 5_000,
    });
    const prev = globalThis.fetch;
    const okFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "  Resposta do provedor.  " } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    globalThis.fetch = okFetch;
    try {
      const out = await gw.complete({
        question: "quantos devices?",
        correlationId: "c-1",
        chunks: [
          {
            domain: "device",
            sourceId: "d1",
            text: "sw-a online",
            freshness: "fresh",
            observedAt: new Date().toISOString(),
          },
        ],
        unavailable: [],
      });
      expect(out.answer).toBe("Resposta do provedor.");
      expect(out.inferences).toHaveLength(1);
      expect(out.inferences[0]?.based_on).toContain("device:d1");
    } finally {
      globalThis.fetch = prev;
    }
  });

  it("complete propaga http e timeout", async () => {
    const gw = new OpenAiCompatibleGateway({
      baseUrl: "https://llm.test/v1/",
      apiKey: "sk-test",
      model: "m1",
      timeoutMs: 5_000,
    });
    const prev = globalThis.fetch;
    const httpFail: typeof fetch = () => Promise.resolve(new Response("nope", { status: 503 }));
    globalThis.fetch = httpFail;
    try {
      await expect(
        gw.complete({
          question: "x",
          correlationId: "c-2",
          chunks: [],
          unavailable: [{ domain: "device", reason: "not_found", message: "sem dado" }],
        }),
      ).rejects.toThrow(/llm_provedor_http:503/);
    } finally {
      globalThis.fetch = prev;
    }

    const abortFetch: typeof fetch = () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      return Promise.reject(err);
    };
    globalThis.fetch = abortFetch;
    try {
      await expect(
        gw.complete({
          question: "x",
          correlationId: "c-3",
          chunks: [],
          unavailable: [],
        }),
      ).rejects.toThrow(/llm_provedor_indisponivel:timeout/);
    } finally {
      globalThis.fetch = prev;
    }
  });

  it("createLlmGateway com chave usa openai_compatible", () => {
    const prevA = process.env.NETOPS_LLM_API_KEY;
    process.env.NETOPS_LLM_API_KEY = "sk-env";
    process.env.NETOPS_LLM_BASE_URL = "https://llm.test/v1";
    process.env.NETOPS_LLM_MODEL = "m";
    try {
      expect(createLlmGateway().name).toBe("openai_compatible");
    } finally {
      if (prevA === undefined) delete process.env.NETOPS_LLM_API_KEY;
      else process.env.NETOPS_LLM_API_KEY = prevA;
      delete process.env.NETOPS_LLM_BASE_URL;
      delete process.env.NETOPS_LLM_MODEL;
    }
  });

  it("envia max_tokens configurável e reasoning_effort só no Gemini", async () => {
    expect(resolveMaxTokens(undefined)).toBe(4096);
    expect(resolveMaxTokens("1200")).toBe(1200);
    expect(resolveReasoningEffort(undefined)).toBe("low");
    expect(providerAceitaReasoningEffort("gemini-2.5-flash", "https://generativelanguage.googleapis.com/v1beta/openai")).toBe(
      true,
    );
    expect(providerAceitaReasoningEffort("gpt-4o-mini", "https://api.openai.com/v1")).toBe(false);

    const gw = new OpenAiCompatibleGateway({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKey: "sk-test",
      model: "gemini-2.5-flash",
      maxTokens: 4096,
      reasoningEffort: "low",
    });
    const prev = globalThis.fetch;
    let corpo: Record<string, unknown> | undefined;
    const fakeFetch: typeof fetch = (_url, init) => {
      const raw =
        typeof init?.body === "string"
          ? init.body
          : init?.body instanceof Buffer
            ? init.body.toString("utf8")
            : "{}";
      corpo = JSON.parse(raw) as Record<string, unknown>;
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
          status: 200,
        }),
      );
    };
    globalThis.fetch = fakeFetch;
    try {
      await gw.complete({
        question: "oi",
        correlationId: "c-gem",
        chunks: [],
        unavailable: [],
      });
      expect(corpo?.max_tokens).toBe(4096);
      expect(corpo?.reasoning_effort).toBe("low");
    } finally {
      globalThis.fetch = prev;
    }
  });
});

describe("createLlmGateway", () => {
  it("sem chave retorna MockLlmGateway", () => {
    const prevA = process.env.NETOPS_LLM_API_KEY;
    const prevB = process.env.COPILOT_LLM_API_KEY;
    delete process.env.NETOPS_LLM_API_KEY;
    delete process.env.COPILOT_LLM_API_KEY;
    expect(createLlmGateway().name).toBe("mock");
    if (prevA !== undefined) process.env.NETOPS_LLM_API_KEY = prevA;
    if (prevB !== undefined) process.env.COPILOT_LLM_API_KEY = prevB;
  });
});

describe("redact-context", () => {
  it("remove org_id e environment_id", () => {
    const out = redactContextRecord({ org_id: "o", environment_id: "e", name: "ok" });
    expect(out).toEqual({ name: "ok" });
  });

  it("campo proibido com valor aborta", () => {
    expect(() => redactContextRecord({ password_hash: "x" })).toThrow(ForbiddenFieldError);
  });

  it("campo proibido nulo é omitido", () => {
    expect(redactContextRecord({ api_key: null, label: "x" })).toEqual({ label: "x" });
  });

  it("redactContextRecords mapeia lista", () => {
    expect(redactContextRecords([{ label: "a" }, { label: "b" }])).toHaveLength(2);
  });
});

describe("parseEnvelope", () => {
  it("rejeita envelope sem correlation_id", () => {
    expect(() =>
      parseEnvelope({
        answer: "x",
        facts: [],
        inferences: [],
        unavailable: [],
        sources: [],
        recommendations: [],
        data_freshness: { oldest_observed_at: null, stale_domains: [] },
      }),
    ).toThrow(EnvelopeInvalidoError);
  });
});

describe("registry", () => {
  it("valida domínios conhecidos", () => {
    expect(isCopilotDomain("device")).toBe(true);
    expect(isCopilotDomain("dominio_inventado")).toBe(false);
    expect(lookupSource("device")?.viewName).toBe("copilot_v_device");
    expect(lookupSource("dominio_inventado")).toBeNull();
  });

  it("T636 registra config_diff/automation_job/incident/docs com RBAC e views", () => {
    expect(isCopilotDomain("config_diff")).toBe(true);
    expect(lookupSource("config_diff")).toEqual({
      domain: "config_diff",
      rbacAction: "device.read",
      viewName: "copilot_v_config_diff",
    });
    expect(lookupSource("automation_job")).toEqual({
      domain: "automation_job",
      rbacAction: "automation.plan.read",
      viewName: "copilot_v_automation_job",
    });
    expect(lookupSource("incident")).toEqual({
      domain: "incident",
      rbacAction: "incident.read",
      viewName: "copilot_v_incident",
    });
    expect(lookupSource("docs")).toEqual({
      domain: "docs",
      rbacAction: "copilot.query",
      viewName: "copilot_v_docs",
    });
  });
});

describe("toEnvelopeUi based_on", () => {
  it("resolve referências parciais em inferências", () => {
    const ui = toEnvelopeUi({
      answer: "x",
      facts: [],
      inferences: [{ text: "inf", confidence: "media", based_on: ["device:abc-123", "sem-colon"] }],
      unavailable: [],
      sources: [],
      recommendations: [],
      correlation_id: "c1",
      data_freshness: { oldest_observed_at: null, stale_domains: [] },
    });
    expect(ui.inferences[0]?.basedOn[0]?.type).toBe("device");
    expect(ui.inferences[0]?.basedOn[0]?.id).toBe("abc-123");
  });
});

describe("parseCopilotQueryResponse aninhado", () => {
  it("aceita envelope aninhado com camelCase", () => {
    const env = {
      answer: "ok",
      facts: [],
      inferences: [],
      unavailable: [],
      sources: [],
      recommendations: [],
      correlation_id: "cid",
      data_freshness: { oldest_observed_at: null, stale_domains: [] },
    };
    const parsed = parseCopilotQueryResponse({
      conversationId: "conv",
      messageId: "msg",
      createdAt: "2026-09-02T00:00:00Z",
      envelope: env,
    });
    expect(parsed.messageId).toBe("msg");
    expect(parsed.envelope.answer).toBe("ok");
  });
});
