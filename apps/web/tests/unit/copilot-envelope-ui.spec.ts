import { describe, it, expect } from "vitest";
import { parseCopilotQueryResponse, toEnvelopeUi } from "../../lib/copilot/envelope-ui.js";
import type { CopilotEnvelope } from "../../lib/copilot/envelope.js";

const envelopeBase = (): CopilotEnvelope => ({
  answer: "Resposta de teste.",
  facts: [
    {
      text: "Dispositivo em stale.",
      permission: "device.read",
      source: {
        type: "device",
        id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        correlationId: "corr-1",
        timestamp: "2026-09-01T10:00:00Z",
      },
    },
  ],
  inferences: [
    {
      text: "Possível credencial expirada.",
      confidence: "media",
      based_on: ["device:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"],
    },
  ],
  unavailable: [
    {
      domain: "connector",
      reason: "permission_denied",
      message: "Conector indisponível para este perfil.",
    },
  ],
  sources: [
    {
      type: "device",
      id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      correlationId: "corr-1",
      timestamp: "2026-09-01T10:00:00Z",
    },
  ],
  recommendations: [{ text: "Verificar credencial.", rationale: "stale", executable: false }],
  correlation_id: "33333333-3333-7333-8333-333333333333",
  data_freshness: { oldest_observed_at: "2026-09-01T10:00:00Z", stale_domains: ["device"] },
});

describe("envelope-ui", () => {
  it("converte recomendações estruturadas em strings para a UI", () => {
    const ui = toEnvelopeUi(envelopeBase());
    expect(ui.recommendations).toEqual(["Verificar credencial."]);
    expect(ui.correlationId).toBe("33333333-3333-7333-8333-333333333333");
    expect(ui.unavailable[0]!.reason).toBe("permissao");
    expect(ui.facts[0]!.source!.observedAt).toBe("2026-09-01T10:00:00Z");
  });

  it("parseCopilotQueryResponse aceita envelope flat da API", () => {
    const env = envelopeBase();
    const parsed = parseCopilotQueryResponse({
      ...env,
      conversation_id: "44444444-4444-7444-8444-444444444444",
    });
    expect(parsed.conversationId).toBe("44444444-4444-7444-8444-444444444444");
    expect(parsed.envelope.answer).toBe("Resposta de teste.");
    expect(parsed.envelope.recommendations[0]).toBe("Verificar credencial.");
  });
});
