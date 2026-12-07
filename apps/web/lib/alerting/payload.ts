/**
 * T156/T166 · Payload do webhook (FR-043, SR-002, ADR-0011).
 *
 * **Metadado de alerta, e nada mais.** O corpo diz QUE um componente caiu,
 * quando e com que severidade — nunca o que havia nele. A allowlist reduz o
 * risco de um destino errado; a sanitização reduz o dano quando um destino
 * legítimo é comprometido.
 *
 * A lista de permissão é a mesma ideia da trilha (FR-013): **campo não
 * declarado não é enviado**. Esquecer de declarar omite, nunca vaza — e é por
 * isso que a lista é positiva, e não uma lista de proibições que precisaria
 * antecipar o que ainda não existe.
 */

/** Campos que PODEM sair. Qualquer outro é descartado, mesmo que exista. */
export const CAMPOS_PERMITIDOS = [
  "alert_id",
  "component",
  "severity",
  "state",
  "scope",
  "first_seen_at",
  "runbook_ref",
  "installation",
] as const;

export type CampoPermitido = (typeof CAMPOS_PERMITIDOS)[number];

/** Categorias fechadas de erro de entrega. Nunca a mensagem crua do destino. */
export const TIPOS_DE_ERRO = ["timeout", "rede", "tls", "recusado"] as const;
export type TipoDeErro = (typeof TIPOS_DE_ERRO)[number];

export type PayloadAlerta = Partial<Record<CampoPermitido, string | null>>;

/**
 * Monta o corpo, descartando o que não está declarado.
 *
 * Recebe `unknown` de propósito: quem chama pode ter em mãos a linha inteira do
 * banco, e o ponto é que passar demais não vaze. Um parâmetro tipado daria a
 * impressão de que a filtragem é redundante — e ela deixaria de existir no dia
 * em que alguém passasse um objeto mais largo.
 */
export function montarPayload(bruto: Record<string, unknown>): PayloadAlerta {
  const saida: PayloadAlerta = {};
  for (const campo of CAMPOS_PERMITIDOS) {
    const valor = bruto[campo];
    if (valor === undefined || valor === null) continue;
    // Só escalar sai. Objeto e vetor são descartados como qualquer campo não
    // declarado — é o caminho fácil de um segredo entrar (mesma postura de
    // `redact` na trilha), e `String({})` produziria "[object Object]", que não
    // informa nada e ainda dá aparência de campo preenchido.
    if (valor instanceof Date) {
      saida[campo] = valor.toISOString();
      continue;
    }
    if (typeof valor === "string") saida[campo] = valor;
    else if (typeof valor === "number" || typeof valor === "boolean") {
      saida[campo] = String(valor);
    }
  }
  return saida;
}

/**
 * Classifica a falha de entrega em categoria fechada.
 *
 * O texto de erro de um destino externo pode conter o que esse destino resolveu
 * ecoar — inclusive dado de outro cliente dele. Guardar a categoria mantém o
 * diagnóstico possível sem trazer conteúdo de terceiro para dentro do banco.
 */
export function classificarErro(erro: unknown): TipoDeErro {
  const nome = erro instanceof Error ? erro.name : "";
  // Só `Error` e `string` viram texto para classificar. Qualquer outra coisa
  // fica sem texto — `String(objeto)` daria "[object Object]", que casaria com
  // regex nenhuma e cairia no padrão de qualquer jeito, com um passo a mais
  // para quem lê entender por quê.
  const texto = erro instanceof Error ? erro.message : typeof erro === "string" ? erro : "";

  if (nome === "TimeoutError" || nome === "AbortError" || /timeout|timed out/i.test(texto)) {
    return "timeout";
  }
  if (/certificate|tls|ssl|self.signed/i.test(texto)) return "tls";
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|fetch failed|network/i.test(texto)) {
    return "rede";
  }
  // O padrão é `recusado`: quando não se sabe classificar, dizer a categoria
  // mais genérica é melhor que inventar uma específica que mandaria quem
  // investiga para o lugar errado.
  return "recusado";
}

/** Backoff exponencial da ADR-0011: 1 s, 2 s, 4 s, 8 s, 16 s. Não configurável. */
export function atrasoDaTentativa(tentativa: number): number {
  return 2 ** (tentativa - 1) * 1000;
}
