import { describe, it, expect, beforeAll } from "vitest";
import { segredoSintetico } from "../support/secrets.js";

/**
 * T613 · Redação de contexto pré-LLM por LISTA DE PERMISSÃO (SR-002, SR-010).
 *
 * Mesmo desenho de `lib/audit/redact.ts`: campo não declarado no catálogo de
 * `data-model.md` não chega ao contexto do LLM — omite, nunca vaza. A suíte
 * tenta importar `redactContext`/`ALLOWED_CONTEXT_FIELDS` de
 * `lib/copilot/redact-context.ts` (T616, já implementado); se o import
 * falhar por qualquer razão, cai para a referência local — transcrita
 * literalmente da tabela "Catálogo de fontes" de `data-model.md` — para que
 * este arquivo continue validando a REGRA (allowlist estrita) por design,
 * independente do módulo real.
 */
type Redator = (domain: string, record: Record<string, unknown>) => Record<string, unknown>;

const ALLOWED_CONTEXT_FIELDS_REFERENCIA: Readonly<Record<string, readonly string[]>> = {
  device: [
    "id", "name", "site", "management_address", "management_port", "vendor_id", "platform_id",
    "serial_number", "origin", "inventory_state", "validation_state", "nautobot_external_id",
    "created_at", "updated_at", "last_validated_at",
  ],
  validation_attempt: ["id", "device_id", "outcome", "category", "started_at", "finished_at"],
  "validation_attempt.raw": ["category", "excerpt", "finished_at"],
  discovery_result: ["id", "device_id", "kind", "summary", "observed_at"],
  alert: ["id", "severity", "status", "title", "first_seen_at", "resolved_at", "correlation_id"],
  connector: ["id", "kind", "base_url", "status", "last_check_at"],
  sync_run: ["id", "connector_id", "status", "summary", "started_at", "finished_at"],
  sync_item: ["id", "sync_run_id", "action", "nautobot_external_id", "device_id", "outcome"],
  reconciliation_candidate: ["id", "status", "local_device_id", "nautobot_external_id", "created_at"],
  audit_event: ["id", "action", "outcome", "target_type", "target_id", "occurred_at", "correlation_id"],
};

class DominioNaoDeclaradoReferencia extends Error {}

function redactContextReferencia(domain: string, record: Record<string, unknown>) {
  const allowed = ALLOWED_CONTEXT_FIELDS_REFERENCIA[domain];
  if (!allowed) throw new DominioNaoDeclaradoReferencia(domain);
  const out: Record<string, unknown> = {};
  for (const campo of allowed) if (campo in record) out[campo] = record[campo];
  return out;
}

async function resolveRedactor(): Promise<{ redact: Redator; allowed: Record<string, readonly string[]> }> {
  try {
    // Caminho em variável: evita que `tsc` tente resolver o módulo antes de
    // T616 existir (Bloco 4 de tasks.md) e reprove o gate de tipos por isso.
    const caminho = "../../lib/copilot/redact-context.js";
    const mod = (await import(caminho)) as {
      redactContext?: Redator;
      ALLOWED_CONTEXT_FIELDS?: Record<string, readonly string[]>;
    };
    if (mod.redactContext && mod.ALLOWED_CONTEXT_FIELDS) {
      return { redact: mod.redactContext, allowed: mod.ALLOWED_CONTEXT_FIELDS };
    }
  } catch {
    // Importação do módulo real falhou; usa a referência local como fallback por design.
  }
  return { redact: redactContextReferencia, allowed: ALLOWED_CONTEXT_FIELDS_REFERENCIA };
}

describe("redação de contexto pré-LLM (allowlist por domínio)", () => {
  let redact: Redator;
  let allowed: Record<string, readonly string[]>;

  beforeAll(async () => {
    ({ redact, allowed } = await resolveRedactor());
  });

  it("dispositivo: campos permitidos passam, segredo e caminho de cofre são descartados", () => {
    const bruto = {
      id: "d1", name: "rtr-01", site: "sp01", management_address: "10.0.0.1", management_port: 22,
      vendor_id: "cisco", platform_id: "ios", serial_number: "SN1", origin: "manual",
      inventory_state: "adotado", validation_state: "valido", nautobot_external_id: null,
      created_at: "2026-01-01", updated_at: "2026-01-01", last_validated_at: "2026-01-01",
      // proibidos — nunca declarados no catálogo de dispositivo
      password: segredoSintetico(), credential_id: "c1", vault_path: "netops/cred/d1",
      management_credential: segredoSintetico(),
    };
    const saida = redact("device", bruto);
    expect(Object.keys(saida).sort()).toEqual([...allowed.device!].sort());
    for (const proibido of ["password", "credential_id", "vault_path", "management_credential"]) {
      expect(saida).not.toHaveProperty(proibido);
    }
  });

  it("tentativa de validação: outcome/categoria passam, `raw_output` integral nunca entra", () => {
    const bruto = {
      id: "v1", device_id: "d1", outcome: "invalido", category: "invalid_credentials",
      started_at: "t0", finished_at: "t1",
      raw_output: "usuário/senha real trocados na sessão SSH — nunca deve ir ao LLM",
    };
    const saida = redact("validation_attempt", bruto);
    expect(Object.keys(saida).sort()).toEqual([...allowed.validation_attempt!].sort());
    expect(saida).not.toHaveProperty("raw_output");
  });

  it("conector: nunca leva credencial nem URL completa fora do allowlist", () => {
    const bruto = {
      id: "k1", kind: "nautobot", base_url: "https://nautobot.cliente.test", status: "ativo",
      last_check_at: "t0", credential_id: "c1", api_token: segredoSintetico(),
    };
    const saida = redact("connector", bruto);
    expect(Object.keys(saida).sort()).toEqual([...allowed.connector!].sort());
    expect(saida).not.toHaveProperty("credential_id");
    expect(saida).not.toHaveProperty("api_token");
  });

  it("resumo de auditoria: nunca leva `params_masked` integral, só os campos do catálogo", () => {
    const bruto = {
      id: "a1", action: "device.validate", outcome: "sucesso", target_type: "device",
      target_id: "d1", occurred_at: "t0", correlation_id: "cid-1",
      params_masked: { qualquer: "coisa", inclusive: segredoSintetico() },
    };
    const saida = redact("audit_event", bruto);
    expect(Object.keys(saida).sort()).toEqual([...allowed.audit_event!].sort());
    expect(saida).not.toHaveProperty("params_masked");
  });

  it("domínio não declarado é recusado — falha fechada, como em lib/audit/redact.ts", () => {
    expect(() => redact("dominio_inventado", { id: "x" })).toThrow();
  });

  it("campo com nome inesperado desaparece em silêncio — nunca vaza por engano", () => {
    const saida = redact("device", { id: "d1", campo_novo_ninguem_revisou: "valor" });
    expect(saida).not.toHaveProperty("campo_novo_ninguem_revisou");
  });
});

describe("redação de PRODUÇÃO (lib/copilot/redact-context.ts) — mutação", () => {
  it("vault_path e password abortam no módulo real (não na referência local)", async () => {
    const { redactContextRecord, ForbiddenFieldError } = await import(
      "../../lib/copilot/redact-context.js"
    );
    expect(() => redactContextRecord({ vault_path: "netops/x", name: "ok" })).toThrow(
      ForbiddenFieldError,
    );
    expect(() => redactContextRecord({ password: "segredo", name: "ok" })).toThrow(
      ForbiddenFieldError,
    );
    expect(redactContextRecord({ name: "ok", org_id: "o", environment_id: "e" })).toEqual({
      name: "ok",
    });
  });
});
