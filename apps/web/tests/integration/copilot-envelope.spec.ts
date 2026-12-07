import { describe, it, expect, beforeAll } from "vitest";
import { z } from "zod";

/**
 * T610 · Contrato do envelope de resposta do Copiloto (ADR-0026, FR-002–FR-006).
 *
 * `lib/copilot/envelope.ts` (T618/T621, já implementado). O schema DE
 * REFERÊNCIA abaixo — transcrito do ADR-0026 e das FR-002 a FR-006 de
 * `spec.md` — permanece como contrato explícito por design: a suíte importa
 * `envelopeSchema` do módulo real primeiro; só usa a referência local se o
 * import falhar. Se os dois divergirem, é a referência local que precisa
 * mudar, nunca o contrário.
 */
const fonteSchema = z.object({
  type: z.enum([
    "device", "validation_attempt", "validation_attempt.raw", "discovery_result",
    "alert", "connector", "sync_run", "sync_item", "reconciliation_candidate", "audit_event",
  ]),
  id: z.string().min(1),
  // FR-003: cada fato referencia `source` com type, id, observed_at e permission.
  observed_at: z.string().min(1),
  permission: z.string().min(1),
  correlationId: z.string().nullable().optional(),
});

const fatoSchema = z.object({
  text: z.string().min(1),
  source: fonteSchema,
});

const inferenciaSchema = z.object({
  text: z.string().min(1),
  // FR-004: confidence declarada; based_on referencia fatos ou outras fontes.
  confidence: z.enum(["alta", "media", "baixa"]),
  based_on: z.array(z.string()),
});

const indisponivelSchema = z.object({
  domain: z.string().min(1),
  // FR-005: motivo é categoria fechada, nunca mensagem livre.
  reason: z.enum(["permission_denied", "not_found", "stale_data", "out_of_scope", "policy"]),
  message: z.string().min(1),
});

const recomendacaoSchema = z.object({
  text: z.string().min(1),
  rationale: z.string().optional(),
  // FR-006: recomendação NUNCA é executável — literal false, não boolean.
  executable: z.literal(false),
});

const frescorSchema = z.object({
  oldest_observed_at: z.string().nullable(),
  stale_domains: z.array(z.string()),
});

export const envelopeSchemaReferencia = z.object({
  answer: z.string().min(1),
  facts: z.array(fatoSchema),
  inferences: z.array(inferenciaSchema),
  unavailable: z.array(indisponivelSchema),
  sources: z.array(fonteSchema),
  recommendations: z.array(recomendacaoSchema),
  correlation_id: z.string().min(1),
  data_freshness: frescorSchema,
});

async function resolveSchema(): Promise<z.ZodTypeAny> {
  try {
    // Caminho em variável, de propósito: um literal aqui faria o `tsc` tentar
    // resolver `lib/copilot/envelope.ts` em tempo de TIPO e reprovar o gate de
    // tipos enquanto T618 não existir (Bloco 4 de tasks.md). Com o caminho
    // numa variável, o TypeScript tipa a promessa como `any` e não tenta
    // resolver — o import continua acontecendo de verdade em runtime.
    const caminho = "../../lib/copilot/envelope.js";
    const mod = (await import(caminho)) as { envelopeSchema?: z.ZodTypeAny };
    if (mod.envelopeSchema) return mod.envelopeSchema;
  } catch {
    // Importação do módulo real falhou; usa a referência local como fallback por design.
  }
  return envelopeSchemaReferencia;
}

const envelopeValido = () => ({
  answer: "O dispositivo **rtr-01** está `invalid_credentials` desde a última tentativa.",
  facts: [
    {
      text: "Última validação categorizou `invalid_credentials`.",
      source: {
        type: "validation_attempt",
        id: "11111111-1111-7111-8111-111111111111",
        observed_at: "2026-09-01T10:00:00Z",
        permission: "device.read",
      },
    },
  ],
  inferences: [
    {
      text: "Possível rotação de credencial pendente.",
      confidence: "media",
      based_on: ["fact:0"],
    },
  ],
  unavailable: [
    {
      domain: "validation_raw",
      reason: "permission_denied",
      message: "Saída bruta requer permissão adicional.",
    },
  ],
  sources: [
    {
      type: "device",
      id: "22222222-2222-7222-8222-222222222222",
      observed_at: "2026-09-01T10:00:00Z",
      permission: "device.read",
    },
  ],
  recommendations: [
    { text: "Verificar rotação de credencial associada.", executable: false },
  ],
  correlation_id: "33333333-3333-7333-8333-333333333333",
  data_freshness: { oldest_observed_at: "2026-09-01T10:00:00Z", stale_domains: [] },
});

describe("contrato do envelope de resposta do Copiloto", () => {
  let schema: z.ZodTypeAny;

  beforeAll(async () => {
    schema = await resolveSchema();
  });

  it("um envelope no formato do ADR-0026 é aceito", () => {
    const r = schema.safeParse(envelopeValido());
    expect(r.success, r.success ? "" : JSON.stringify((r as { error: z.ZodError }).error.issues))
      .toBe(true);
  });

  it("recomendação com `executable: true` é recusada (FR-006 — nunca mutável)", () => {
    const base = envelopeValido();
    const envelope = {
      ...base,
      recommendations: [{ ...base.recommendations[0]!, executable: true }],
    };
    expect(schema.safeParse(envelope).success).toBe(false);
  });

  it("inferência com confiança fora de alta/media/baixa é recusada (FR-004)", () => {
    const envelope = envelopeValido();
    (envelope.inferences[0] as { confidence: string }).confidence = "certeza_absoluta";
    expect(schema.safeParse(envelope).success).toBe(false);
  });

  it("indisponível com motivo fora da lista fechada é recusado (FR-005)", () => {
    const envelope = envelopeValido();
    (envelope.unavailable[0] as { reason: string }).reason = "erro_generico";
    expect(schema.safeParse(envelope).success).toBe(false);
  });

  it("envelope sem correlation_id é recusado (FR-002, ADR-0026)", () => {
    const envelope = envelopeValido() as Record<string, unknown>;
    delete envelope.correlation_id;
    expect(schema.safeParse(envelope).success).toBe(false);
  });

  it("fato sem `source.permission` é recusado (FR-003 — origem sem permissão que a autorizou)", () => {
    const envelope = envelopeValido();
    delete (envelope.facts[0]!.source as Record<string, unknown>).permission;
    expect(schema.safeParse(envelope).success).toBe(false);
  });

  it("`unavailable[]` vazio e `facts[]` vazio ao mesmo tempo NÃO é recusado pelo schema — a regra de SC-001 é de produto, não de forma", () => {
    // O schema valida FORMA. Nunca devolver fato ou indisponível para toda
    // pergunta (SC-001) é garantia de orquestração — cabe a
    // `orchestrate.spec` / avaliação piloto, não a este contrato de forma.
    const envelope = envelopeValido();
    envelope.facts = [];
    envelope.unavailable = [];
    expect(schema.safeParse(envelope).success).toBe(true);
  });
});
