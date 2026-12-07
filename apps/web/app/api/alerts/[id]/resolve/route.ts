import { transicionarAlerta } from "@/lib/alerting/transition.js";

/**
 * T170 · Resolução de alerta (FR-043, FR-047).
 *
 * Permissão mais estreita que a de reconhecer: resolver encerra a contagem de
 * indisponibilidade. Quem pode dizer "estou vendo" não necessariamente pode
 * dizer "acabou".
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  return transicionarAlerta(request, (await ctx.params).id, "resolvido");
}
