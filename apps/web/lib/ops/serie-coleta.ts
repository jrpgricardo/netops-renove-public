import type postgres from "postgres";

/** Um dia com coleta NAPALM real. Dias sem linha não entram — zero inventado seria falha falsa. */
export type PontoColeta = {
  dia: string;
  ok: number;
  total: number;
  pct: number;
};

export function pontosDeColeta(
  linhas: { dia: string; ok: number; total: number }[],
): PontoColeta[] {
  const pontos: PontoColeta[] = [];
  for (const linha of linhas) {
    if (!Number.isInteger(linha.total) || linha.total <= 0) continue;
    const ok = Math.max(0, Math.min(linha.ok, linha.total));
    pontos.push({
      dia: linha.dia,
      ok,
      total: linha.total,
      pct: Math.round((ok / linha.total) * 100),
    });
  }
  return pontos;
}

/** Sucesso de get_facts por dia, últimos 14 dias, só dias com coleta. RLS do par ativo. */
export async function lerSerieColeta(tx: postgres.TransactionSql): Promise<PontoColeta[]> {
  const linhas = await tx<{ dia: string; ok: number; total: number }[]>`
    select to_char(date_trunc('day', collected_at), 'YYYY-MM-DD') as dia,
           count(*) filter (where outcome = 'sucesso')::int as ok,
           count(*)::int as total
      from device_napalm_facts
     where collected_at >= now() - interval '14 days'
     group by 1
     order by 1`;
  return pontosDeColeta(linhas);
}
