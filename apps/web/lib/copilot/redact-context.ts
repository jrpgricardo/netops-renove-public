/**
 * T616/SR-010 · Redação pré-LLM (ADR-0023 guarda 6, security-requirements.md).
 *
 * A REGRA, textual: "se não pode ir à trilha, não entra no LLM". Os
 * retrievers já consultam SÓ views allowlisted por coluna (ADR-0025) — esta é
 * a SEGUNDA barreira, deliberadamente redundante. E ela FALHA FECHADO: um
 * campo proibido com valor não é omitido em silêncio aqui, porque silêncio
 * nesta camada esconderia um defeito de view que a revisão deveria ter
 * pegado. A consulta inteira aborta — SR-010 exige exatamente isso.
 */

const FORBIDDEN_KEY_PATTERN =
  /(password|senha|token|secret|segredo|community|private_?key|chave_privada|credential_value|valor_credencial|vault_path|cookie|jwt|session_id|api_key|access_token|stack_?trace|dsn|raw_output|raw_content|full_output|body_raw|header)/i;

/** Colunas de escopo: nunca vão ao LLM — quem lê já sabe o par ativo. */
const SCOPE_KEYS = new Set(["org_id", "environment_id"]);

export class ForbiddenFieldError extends Error {
  constructor(readonly field: string) {
    super(
      `campo_proibido_no_contexto_llm: '${field}' não pode entrar no contexto do ` +
        "Copiloto (SR-010) — a view precisa ser corrigida, não o retriever que a consulta.",
    );
    this.name = "ForbiddenFieldError";
  }
}

/**
 * Redige um registro JÁ vindo de uma view `copilot_v_*` allowlisted.
 *
 * Chave proibida com valor NULO é só omitida — a coluna pode existir por
 * razão estrutural (ex.: `subject_id` de alerta singular) sem carregar valor
 * nunca. Chave proibida COM valor é falha fechada: significa que uma view
 * expôs o que a allowlist de `data-model.md` não previu.
 */
export function redactContextRecord(
  record: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (SCOPE_KEYS.has(key)) continue;
    if (FORBIDDEN_KEY_PATTERN.test(key)) {
      if (value !== null && value !== undefined) throw new ForbiddenFieldError(key);
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function redactContextRecords(
  records: readonly Readonly<Record<string, unknown>>[],
): Record<string, unknown>[] {
  return records.map(redactContextRecord);
}

/**
 * T641/FR-010 · Redação de VALOR de excerpt bruto antes do fato/LLM.
 *
 * A view já trunca a 2 KiB e o conteúdo em `discovery_raw` nasce como
 * `content_redacted`. Mesmo assim, esta passagem mascara padrões de
 * segredo que possam ter escapado à redação de origem — e é a barreira
 * obrigatória ANTES de `describeFact` / context-pack (SR-010).
 *
 * Cap defensivo: 2048 caracteres, alinhado à view.
 */
const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\b(password|passwd|pwd|senha)\s*[:=]\s*\S+/gi,
  /\b(community|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi,
  /\b-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gi,
];

export function redactRawExcerpt(excerpt: string): string {
  let out = excerpt.slice(0, 2048);
  for (const pat of SECRET_VALUE_PATTERNS) {
    out = out.replace(pat, "[REDACTED]");
  }
  return out;
}
