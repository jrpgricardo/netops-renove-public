import { transicionarAlerta } from "@/lib/alerting/transition.js";

/**
 * T170 · Reconhecimento de alerta (FR-043, FR-047).
 *
 * Reconhecer diz "estou vendo"; resolver diz "acabou". São permissões
 * diferentes porque são afirmações diferentes — e a segunda encerra a contagem
 * de indisponibilidade que alimenta FR-041 e SC-012.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  return transicionarAlerta(request, (await ctx.params).id, "reconhecido");
}
