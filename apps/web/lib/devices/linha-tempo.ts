import type postgres from "postgres";

export type EventoLinhaTempo = {
  occurredAt: string;
  kind: "napalm_coleta" | "oxidized_vinculo";
  source: string;
  outcome: string | null;
  summary: string;
};

type LinhaBruta = {
  occurred_at: Date;
  kind: "napalm_coleta" | "oxidized_vinculo";
  source: string;
  outcome: string | null;
  summary: string;
};

export async function lerLinhaTempoDispositivo(
  tx: postgres.TransactionSql,
  deviceId: string,
  limite = 30,
): Promise<EventoLinhaTempo[]> {
  const teto = Math.min(Math.max(limite, 1), 30);
  const linhas = await tx<LinhaBruta[]>`
    (
      select collected_at as occurred_at, 'napalm_coleta'::text as kind,
             'get_facts'::text as source, outcome::text, 'Coleta NAPALM get_facts'::text as summary
        from device_napalm_facts where device_id = ${deviceId}
      union all
      select collected_at, 'napalm_coleta', source, outcome::text, 'Coleta NAPALM get_interfaces'
        from device_napalm_interfaces where device_id = ${deviceId}
      union all
      select collected_at, 'napalm_coleta', source, outcome::text, 'Coleta NAPALM get_route_to'
        from device_napalm_routes where device_id = ${deviceId}
      union all
      select collected_at, 'napalm_coleta', source, outcome::text, 'Coleta NAPALM get_bgp_neighbors'
        from device_napalm_neighbors where device_id = ${deviceId}
      union all
      select created_at, 'oxidized_vinculo', 'oxidized_node', null, 'Vínculo Oxidized criado'
        from device_oxidized_node where device_id = ${deviceId}
      union all
      select updated_at, 'oxidized_vinculo', 'oxidized_node', null, 'Vínculo Oxidized atualizado'
        from device_oxidized_node
       where device_id = ${deviceId} and updated_at > created_at
    )
    order by occurred_at desc
    limit ${teto}`;
  return linhas.map((linha) => ({
    occurredAt: linha.occurred_at.toISOString(),
    kind: linha.kind,
    source: linha.source,
    outcome: linha.outcome,
    summary: linha.summary,
  }));
}
