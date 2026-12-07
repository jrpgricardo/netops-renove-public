import type postgres from "postgres";

export type AchadoDiagnostico = {
  codigo: string;
  severidade: "info" | "aviso" | "alta";
  resumo: string;
  fonte: string;
  occurredAt: string | null;
};

type ColetaResumo = {
  fonte: string;
  outcome: string;
  collected_at: Date;
};

export async function diagnosticarDispositivoLocal(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<AchadoDiagnostico[]> {
  const achados: AchadoDiagnostico[] = [];

  const [vinculo] = await tx<{ device_id: string }[]>`
    select device_id from device_oxidized_node where device_id = ${deviceId} limit 1`;
  if (!vinculo) {
    achados.push({
      codigo: "oxidized_vinculo_ausente",
      severidade: "info",
      resumo: "Nenhum nó Oxidized vinculado. Isso não significa ausência de backup.",
      fonte: "device_oxidized_node",
      occurredAt: null,
    });
  }

  const coletas = await tx<ColetaResumo[]>`
    (
      select 'get_facts'::text as fonte, outcome::text, collected_at
        from device_napalm_facts where device_id = ${deviceId}
      union all
      select source, outcome::text, collected_at
        from device_napalm_interfaces where device_id = ${deviceId}
      union all
      select source, outcome::text, collected_at
        from device_napalm_routes where device_id = ${deviceId}
      union all
      select source, outcome::text, collected_at
        from device_napalm_neighbors where device_id = ${deviceId}
    )
    order by collected_at desc
    limit 20`;

  if (coletas.length === 0) {
    achados.push({
      codigo: "napalm_sem_coleta",
      severidade: "aviso",
      resumo: "Nenhuma coleta NAPALM registrada para este dispositivo.",
      fonte: "napalm",
      occurredAt: null,
    });
  } else {
    const porFonte = new Map<string, ColetaResumo>();
    for (const linha of coletas) {
      if (!porFonte.has(linha.fonte)) porFonte.set(linha.fonte, linha);
    }
    for (const ultima of porFonte.values()) {
      if (ultima.outcome === "falha" || ultima.outcome === "capacidade_nao_suportada") {
        achados.push({
          codigo: "napalm_ultima_falha",
          severidade: ultima.outcome === "falha" ? "alta" : "aviso",
          resumo: `Última coleta ${ultima.fonte} resultou em ${ultima.outcome}.`,
          fonte: ultima.fonte,
          occurredAt: ultima.collected_at.toISOString(),
        });
      }
    }
  }

  const [ifaces] = await tx<{ interfaces: unknown; collected_at: Date; outcome: string }[]>`
    select interfaces, collected_at, outcome
      from device_napalm_interfaces
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  if (ifaces && ifaces.outcome === "sucesso" && Array.isArray(ifaces.interfaces)) {
    const down = ifaces.interfaces.filter((item) => {
      if (!item || typeof item !== "object") return false;
      return (item as { is_up?: unknown }).is_up === false;
    });
    if (down.length > 0) {
      achados.push({
        codigo: "interface_down",
        severidade: "alta",
        resumo: `${down.length} interface(s) com is_up=false na última coleta get_interfaces.`,
        fonte: "get_interfaces",
        occurredAt: ifaces.collected_at.toISOString(),
      });
    }
  }

  return achados;
}
