import { NextResponse } from "next/server";

/**
 * Saúde RASA e pública (FR-036).
 *
 * Responde apenas se o processo está vivo, para o orquestrador decidir sobre
 * reinício e roteamento. Nenhum detalhe interno: estado de banco, de cofre ou
 * de sonda não sai por caminho não autenticado, porque um atacante que
 * descobre "o cofre está fora" ganha a janela em que a plataforma é mais
 * frágil. Esses detalhes ficam em /api/health/components, sob perfil.
 */
export function GET(): Response {
  return NextResponse.json(
    { status: "vivo" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
