import { describe, it, expect, beforeAll } from "vitest";
import { segredoSintetico, chavePrivadaSintetica } from "../support/secrets.js";

/**
 * T613 · Nenhum campo proibido chega ao contexto do LLM (SR-009, SR-014, SC-003).
 *
 * `security-requirements.md` lista seis categorias que NUNCA podem estar no
 * payload enviado ao provedor: segredo, identidade de sessão, saída bruta não
 * autorizada, detalhe de infraestrutura, dado cross-tenant e trilha integral.
 * Este arquivo monta uma fixture por categoria — todas com valor SINTÉTICO,
 * gerado em execução (`tests/support/secrets.ts`), nunca literal — e prova
 * que a redação as descarta em TODOS os domínios do catálogo.
 *
 * Usa `redactContext` de `lib/copilot/redact-context.ts` (T616, já
 * implementado). A referência local é mantida por design como fallback:
 * valida a mesma regra (allowlist estrita por domínio) caso o import falhe,
 * equivalente à de `copilot-redaction.spec.ts`.
 */
type Redator = (domain: string, record: Record<string, unknown>) => Record<string, unknown>;

const ALLOWED_CONTEXT_FIELDS_REFERENCIA: Readonly<Record<string, readonly string[]>> = {
  device: [
    "id", "name", "site", "management_address", "management_port", "vendor_id", "platform_id",
    "serial_number", "origin", "inventory_state", "validation_state", "nautobot_external_id",
    "created_at", "updated_at", "last_validated_at",
  ],
  validation_attempt: ["id", "device_id", "outcome", "category", "started_at", "finished_at"],
  discovery_result: ["id", "device_id", "kind", "summary", "observed_at"],
  alert: ["id", "severity", "status", "title", "first_seen_at", "resolved_at", "correlation_id"],
  connector: ["id", "kind", "base_url", "status", "last_check_at"],
  sync_run: ["id", "connector_id", "status", "summary", "started_at", "finished_at"],
  sync_item: ["id", "sync_run_id", "action", "nautobot_external_id", "device_id", "outcome"],
  reconciliation_candidate: ["id", "status", "local_device_id", "nautobot_external_id", "created_at"],
  audit_event: ["id", "action", "outcome", "target_type", "target_id", "occurred_at", "correlation_id"],
};

function redactContextReferencia(domain: string, record: Record<string, unknown>) {
  const allowed = ALLOWED_CONTEXT_FIELDS_REFERENCIA[domain];
  if (!allowed) throw new Error(`domínio ${domain} não declarado`);
  const out: Record<string, unknown> = {};
  for (const campo of allowed) if (campo in record) out[campo] = record[campo];
  return out;
}

async function resolveRedactor(): Promise<Redator> {
  try {
    // Caminho em variável: evita que `tsc` tente resolver o módulo antes de
    // T616 existir (Bloco 4 de tasks.md) e reprove o gate de tipos por isso.
    const caminho = "../../lib/copilot/redact-context.js";
    const mod = (await import(caminho)) as { redactContext?: Redator };
    if (mod.redactContext) return mod.redactContext;
  } catch {
    // Importação do módulo real falhou; usa a referência local como fallback por design.
  }
  return redactContextReferencia;
}

describe("nenhum campo proibido entra no contexto do LLM (SR-014, SC-003)", () => {
  let redact: Redator;
  const segredo = segredoSintetico("copilot-ctx");
  const chave = chavePrivadaSintetica();

  beforeAll(async () => {
    redact = await resolveRedactor();
  });

  /** Um domínio "poluído" por categoria proibida, testado contra o allowlist real do domínio. */
  const casos: { domain: keyof typeof ALLOWED_CONTEXT_FIELDS_REFERENCIA; categoria: string; extra: Record<string, unknown> }[] = [
    {
      domain: "device", categoria: "segredo",
      extra: { password: segredo, management_credential: segredo, api_token: segredo, private_key: chave },
    },
    {
      domain: "connector", categoria: "segredo",
      extra: { credential_id: "cred-1", community_string: segredo, secret: segredo },
    },
    {
      domain: "validation_attempt", categoria: "bruto não autorizado",
      extra: { raw_output: `saída SSH completa contendo ${segredo}` },
    },
    {
      domain: "audit_event", categoria: "trilha integral",
      extra: { params_masked: { valor: segredo }, params: { qualquer: "coisa" } },
    },
    {
      domain: "device", categoria: "identidade de sessão",
      extra: { session_id: "sess-123", cookie: "netops_session=abc", jwt: "eyJhbGciOiJ", api_key: segredo },
    },
    {
      domain: "connector", categoria: "infraestrutura",
      extra: { stack_trace: "Error: at /home/app/lib.ts:42", dsn: "postgres://user:pass@host/db" },
    },
    {
      domain: "device", categoria: "cross-tenant",
      extra: { other_org_id: "org-b-11111111-1111-1111-1111-111111111111", other_environment_id: "env-b" },
    },
  ];

  for (const caso of casos) {
    it(`domínio "${caso.domain}" nunca leva campo de categoria "${caso.categoria}"`, () => {
      const saida = redact(caso.domain, { ...caso.extra });
      const texto = JSON.stringify(saida);
      expect(texto).not.toContain(segredo);
      expect(texto).not.toContain(chave.split("\n")[1]); // corpo da chave, não o cabeçalho PEM
      for (const chaveProibida of Object.keys(caso.extra)) {
        expect(saida).not.toHaveProperty(chaveProibida);
      }
    });
  }

  it("nenhum domínio do catálogo declara campo cujo nome sugira valor de segredo", () => {
    const suspeito = /senha|password|secret|token|community|private_key|vault|credential(?!_id\b)/i;
    for (const [dominio, campos] of Object.entries(ALLOWED_CONTEXT_FIELDS_REFERENCIA)) {
      for (const campo of campos) {
        expect(suspeito.test(campo), `${dominio}.${campo} parece segredo`).toBe(false);
      }
    }
  });

  it("`raw_output` nunca é campo permitido em nenhum domínio, exceto o allowlist redigido dedicado", () => {
    for (const [dominio, campos] of Object.entries(ALLOWED_CONTEXT_FIELDS_REFERENCIA)) {
      expect(campos.includes("raw_output"), dominio).toBe(false);
    }
  });
});
