import type postgres from "postgres";
import { arestasDeVizinhos } from "@/lib/ops/topologia-mapa.js";

export type RaioDeImpacto = {
  dispositivo: { id: string; name: string; site: string } | null;
  mesmoSite: { id: string; name: string }[];
  vizinhos: string[];
  conflitos: number;
  outrosIncidentesAbertos: number;
};

export async function lerRaioDeImpacto(
  tx: postgres.TransactionSql,
  deviceId: string | null,
  incidenteId: string,
): Promise<RaioDeImpacto> {
  const vazio: RaioDeImpacto = {
    dispositivo: null,
    mesmoSite: [],
    vizinhos: [],
    conflitos: 0,
    outrosIncidentesAbertos: 0,
  };
  if (!deviceId) return vazio;

  const [dev] = await tx<{ id: string; name: string; site: string }[]>`
    select id, name, site from device
     where id = ${deviceId} and archived_at is null`;
  if (!dev) return vazio;

  const site = dev.site.trim();
  const mesmoSite = site
    ? await tx<{ id: string; name: string }[]>`
        select id, name from device
         where site = ${site}
           and id <> ${deviceId}
           and archived_at is null
         order by name
         limit 20`
    : [];

  const [coleta] = await tx<{ neighbors: unknown }[]>`
    select neighbors from device_napalm_neighbors
     where device_id = ${deviceId} and outcome = 'sucesso'
     order by collected_at desc
     limit 1`;

  const [conf] = await tx<{ n: string }[]>`
    select count(*)::text as n from automation_plan_conflict
     where device_id = ${deviceId}`;

  const [inc] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_incident
     where device_id = ${deviceId}
       and id <> ${incidenteId}
       and state <> 'encerrado'`;

  return {
    dispositivo: { id: dev.id, name: dev.name, site: site || "(sem site)" },
    mesmoSite,
    vizinhos: arestasDeVizinhos(coleta?.neighbors),
    conflitos: Number(conf?.n ?? 0),
    outrosIncidentesAbertos: Number(inc?.n ?? 0),
  };
}
