import { NextResponse } from "next/server";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { dispositivosPorCredencial } from "@/lib/devices/registry.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, _request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "credential.rotate");
    if (negado) return negado;

    const [cred] = await tx<{ id: string }[]>`
      select id from credential where id = ${id} and status = 'ativa'`;
    if (!cred) throw new DomainError(404, "nao_encontrado");

    const devices = await dispositivosPorCredencial(tx, id);
    return NextResponse.json(
      { credential_id: id, count: devices.length, devices },
      { headers: semCache },
    );
  });
}
