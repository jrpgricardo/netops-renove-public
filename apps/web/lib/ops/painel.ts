import type postgres from "postgres";
import { lerCoberturaLocal, type CoberturaLocal } from "@/lib/devices/cobertura-local.js";
import { listarEventosRecentes, type EventoOperacional } from "@/lib/ops/eventos.js";
import type { EstadoIncidente, SeveridadeIncidente } from "@/lib/ops/incidentes.js";

/**
 * 0062 · Agregados do painel operacional (PRD §7) + Fase 2 densidade NOC.
 * Só contagens/listas locais sob RLS. Sem I/O externo e sem métricas inventadas.
 */

export type FatiaDonut = { chave: string; rotulo: string; valor: number; cor: string };

export type IncidentePainel = {
  id: string;
  title: string;
  severity: SeveridadeIncidente;
  state: EstadoIncidente;
  updatedAt: string;
  assigneeUserId: string | null;
};

export type MudancaPainel = {
  id: string;
  intentText: string | null;
  status: string;
  createdAt: string;
  conflictCount: number;
  hasBlockingConflicts: boolean;
};

export type BackupRecente = {
  id: string;
  deviceId: string;
  deviceName: string;
  capturedAt: string;
  source: string;
};

export type SiteTopologia = {
  site: string;
  dispositivos: number;
};

export type VariacaoKpi = {
  /** Percentual inteiro; `null` quando não há base histórica comparável. */
  pct: number | null;
  atual: number;
  anterior: number;
};

export type PainelOperacional = {
  cobertura: CoberturaLocal;
  incidentesAbertos: number;
  incidentesCriticos: number;
  planosEmCurso: number;
  planosEmExecucao: number;
  batfishNaoSucesso: number;
  alertasAbertos: number;
  alertasAlta: number;
  eventosRecentes: EventoOperacional[];
  mudancas24h: number;
  /** Eventos `kind = mudanca` na mesma janela de Relatórios (`JANELA_MUDANCAS_DIAS`). */
  mudancas7d: number;
  /** Saúde derivada de coleta NAPALM (sem ping externo). */
  saudeAmbiente: FatiaDonut[];
  dispositivosPorFabricante: FatiaDonut[];
  incidentesPorSeveridade: FatiaDonut[];
  incidentesEmAndamento: IncidentePainel[];
  mudancasEmAndamento: MudancaPainel[];
  backupStatus: FatiaDonut[];
  ultimosBackups: BackupRecente[];
  topologiaSites: SiteTopologia[];
  variacao: {
    dispositivos: VariacaoKpi;
    incidentes: VariacaoKpi;
    mudancas: VariacaoKpi;
    alertas: VariacaoKpi;
  };
};

/** Planos que ainda não terminaram — snapshot, sem janela de tempo. */
export const PLANOS_EM_CURSO = [
  "rascunho",
  "aguardando_aprovacao",
  "requer_revisao",
  "aprovado",
  "em_execucao",
] as const;

/** Janela dos eventos `ops_event.kind = mudanca` no painel e em Relatórios. */
export const JANELA_MUDANCAS_DIAS = 7;

/** Verde = saudável; vermelho = falha real; cinza = ausência de dado. */
export const COR_OK = "#059669";
export const COR_FALHA = "#dc2626";
export const COR_AUSENCIA = "#94a3b8";

const PALETA_NEUTRA = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#0f766e", "#64748b"];

const STATUS_FALHA = new Set([
  "falhou",
  "falha",
  "failed",
  "erro",
  "error",
  "pos_checagem_falhou",
  "degradado",
  "critica",
]);

const STATUS_AUSENCIA = new Set([
  "rascunho",
  "cancelado",
  "cancelado_execucao",
  "expirado",
]);

export function janelaDias(dias: number, agora = new Date()) {
  const ate = agora;
  const de = new Date(ate.getTime() - dias * 86_400_000);
  return {
    de,
    ate,
    anteriorDe: new Date(de.getTime() - dias * 86_400_000),
    anteriorAte: de,
  };
}

/** Cinza para ausência (`sem*`, rascunho); vermelho só para falha ou degradado. */
export function corFatia(chave: string, indice = 0): string {
  const k = chave.toLowerCase();
  if (STATUS_FALHA.has(k)) return COR_FALHA;
  if (k.startsWith("sem") || k.includes("ausente") || STATUS_AUSENCIA.has(k)) return COR_AUSENCIA;
  if (k === "online" || k === "vinculado" || k === "napalm") return COR_OK;
  if (k === "ox") return "#2563eb";
  return PALETA_NEUTRA[indice % PALETA_NEUTRA.length]!;
}

export function fatiasSaudeAmbiente(cobertura: {
  dispositivos: number;
  comColetaNapalm: number;
  comFalhaNapalmRecente: number;
}): FatiaDonut[] {
  const comColetaOk = Math.max(0, cobertura.comColetaNapalm - cobertura.comFalhaNapalmRecente);
  const semColeta = Math.max(0, cobertura.dispositivos - cobertura.comColetaNapalm);
  return [
    { chave: "online", rotulo: "Com coleta OK", valor: comColetaOk, cor: COR_OK },
    {
      chave: "degradado",
      rotulo: "Falha recente",
      valor: cobertura.comFalhaNapalmRecente,
      cor: COR_FALHA,
    },
    { chave: "sem_coleta", rotulo: "Sem coleta", valor: semColeta, cor: COR_AUSENCIA },
  ];
}

export function resumirPlanosEmCurso(linhas: { status: string; total: number }[]) {
  const emCurso = new Set<string>(PLANOS_EM_CURSO);
  let planosEmCurso = 0;
  let planosEmExecucao = 0;
  for (const linha of linhas) {
    if (!emCurso.has(linha.status)) continue;
    planosEmCurso += linha.total;
    if (linha.status === "em_execucao") planosEmExecucao += linha.total;
  }
  return { planosEmCurso, planosEmExecucao };
}

const CORES_SEVERIDADE: Record<SeveridadeIncidente, string> = {
  critica: "#dc2626",
  alta: "#ea580c",
  media: "#ca8a04",
  baixa: "#2563eb",
};

const CORES_FABRICANTE = ["#2563eb", "#7c3aed", "#059669", "#d97706", "#db2777", "#64748b"];

function variacao(atual: number, anterior: number): VariacaoKpi {
  if (anterior === 0) {
    return { pct: atual === 0 ? 0 : null, atual, anterior };
  }
  return { pct: Math.round(((atual - anterior) / anterior) * 100), atual, anterior };
}

export async function lerPainelOperacional(
  tx: postgres.TransactionSql,
): Promise<PainelOperacional> {
  const cobertura = await lerCoberturaLocal(tx);

  const [inc] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_incident
     where state <> 'encerrado'`;

  const [incCrit] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_incident
     where state <> 'encerrado' and severity = 'critica'`;

  const [planos] = await tx<{ n: string }[]>`
    select count(*)::text as n from automation_plan
     where status = any(${[...PLANOS_EM_CURSO]})`;

  const [planosExec] = await tx<{ n: string }[]>`
    select count(*)::text as n from automation_plan
     where status = 'em_execucao'`;

  const [batfish] = await tx<{ n: string }[]>`
    select count(*)::text as n from batfish_validation
     where outcome <> 'sucesso'`;

  const [alertas] = await tx<{ n: string }[]>`
    select count(*)::text as n from alert
     where state in ('aberto', 'reconhecido')`;

  const [alertasAlta] = await tx<{ n: string }[]>`
    select count(*)::text as n from alert
     where state in ('aberto', 'reconhecido') and severity = 'critico'`;

  const [mudancas] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_event
     where kind = 'mudanca'
       and occurred_at >= now() - interval '24 hours'`;

  const [mudancasAnt] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_event
     where kind = 'mudanca'
       and occurred_at >= now() - interval '48 hours'
       and occurred_at < now() - interval '24 hours'`;

  const janela7 = janelaDias(JANELA_MUDANCAS_DIAS);
  const [mudancas7] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_event
     where kind = 'mudanca'
       and occurred_at >= ${janela7.de}
       and occurred_at < ${janela7.ate}`;

  const [inc24] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_incident
     where created_at >= now() - interval '24 hours'`;

  const [incAnt] = await tx<{ n: string }[]>`
    select count(*)::text as n from ops_incident
     where created_at >= now() - interval '48 hours'
       and created_at < now() - interval '24 hours'`;

  const [alertas24] = await tx<{ n: string }[]>`
    select count(*)::text as n from alert
     where first_seen_at >= now() - interval '24 hours'`;

  const [alertasAnt] = await tx<{ n: string }[]>`
    select count(*)::text as n from alert
     where first_seen_at >= now() - interval '48 hours'
       and first_seen_at < now() - interval '24 hours'`;

  const eventosRecentes = await listarEventosRecentes(tx, 8);

  const sevRows = await tx<{ severity: SeveridadeIncidente; n: string }[]>`
    select severity, count(*)::text as n from ops_incident
     where state <> 'encerrado'
     group by severity`;

  const incidentesPorSeveridade: FatiaDonut[] = (
    ["critica", "alta", "media", "baixa"] as SeveridadeIncidente[]
  ).map((s) => ({
    chave: s,
    rotulo: s === "critica" ? "Crítica" : s === "alta" ? "Alta" : s === "media" ? "Média" : "Baixa",
    valor: Number(sevRows.find((r) => r.severity === s)?.n ?? 0),
    cor: CORES_SEVERIDADE[s],
  }));

  const vendorRows = await tx<{ vendor_id: string; vendor_name: string; n: string }[]>`
    select d.vendor_id, coalesce(v.name, d.vendor_id) as vendor_name, count(*)::text as n
      from device d
      left join vendor v on v.id = d.vendor_id
     where d.archived_at is null
     group by d.vendor_id, v.name
     order by count(*) desc`;

  const dispositivosPorFabricante: FatiaDonut[] = vendorRows.map((r, i) => ({
    chave: r.vendor_id,
    rotulo: r.vendor_name,
    valor: Number(r.n),
    cor: CORES_FABRICANTE[i % CORES_FABRICANTE.length]!,
  }));

  const saudeAmbiente = fatiasSaudeAmbiente(cobertura);

  const semOxidized = Math.max(0, cobertura.dispositivos - cobertura.comVinculoOxidized);
  const backupStatus: FatiaDonut[] = [
    {
      chave: "vinculado",
      rotulo: "Com Oxidized",
      valor: cobertura.comVinculoOxidized,
      cor: COR_OK,
    },
    { chave: "sem", rotulo: "Sem vínculo", valor: semOxidized, cor: COR_AUSENCIA },
  ];

  const incidentesEmAndamento = (
    await tx<
      {
        id: string;
        title: string;
        severity: SeveridadeIncidente;
        state: EstadoIncidente;
        updated_at: Date;
        assignee_user_id: string | null;
      }[]
    >`
      select id, title, severity, state, updated_at, assignee_user_id
        from ops_incident
       where state <> 'encerrado'
       order by
         case severity
           when 'critica' then 0 when 'alta' then 1 when 'media' then 2 else 3
         end,
         updated_at desc
       limit 8`
  ).map((r) => ({
    id: r.id,
    title: r.title,
    severity: r.severity,
    state: r.state,
    updatedAt: r.updated_at.toISOString(),
    assigneeUserId: r.assignee_user_id,
  }));

  const mudancasEmAndamento = (
    await tx<
      {
        id: string;
        intent_text: string;
        status: string;
        created_at: Date;
        conflict_count: number;
        has_blocking_conflicts: boolean;
      }[]
    >`
      select id, intent_text, status, created_at, conflict_count, has_blocking_conflicts
        from automation_plan
       where status = any(${[...PLANOS_EM_CURSO]})
       order by
         case status
           when 'em_execucao' then 0
           when 'aguardando_aprovacao' then 1
           when 'requer_revisao' then 2
           when 'aprovado' then 3
           else 4
         end,
         updated_at desc
       limit 8`
  ).map((r) => ({
    id: r.id,
    intentText: r.intent_text,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    conflictCount: r.conflict_count,
    hasBlockingConflicts: r.has_blocking_conflicts,
  }));

  const ultimosBackups = (
    await tx<
      {
        id: string;
        device_id: string;
        device_name: string;
        captured_at: Date;
        source: string;
      }[]
    >`
      select e.id, e.device_id, d.name as device_name, e.captured_at, e.source
        from automation_device_backup_evidence e
        join device d on d.id = e.device_id
       order by e.captured_at desc
       limit 6`
  ).map((r) => ({
    id: r.id,
    deviceId: r.device_id,
    deviceName: r.device_name,
    capturedAt: r.captured_at.toISOString(),
    source: r.source,
  }));

  const topologiaSites = (
    await tx<{ site: string; n: string }[]>`
      select coalesce(nullif(trim(site), ''), '(sem site)') as site, count(*)::text as n
        from device
       where archived_at is null
       group by 1
       order by count(*) desc
       limit 8`
  ).map((r) => ({ site: r.site, dispositivos: Number(r.n) }));

  return {
    cobertura,
    incidentesAbertos: Number(inc?.n ?? 0),
    incidentesCriticos: Number(incCrit?.n ?? 0),
    planosEmCurso: Number(planos?.n ?? 0),
    planosEmExecucao: Number(planosExec?.n ?? 0),
    batfishNaoSucesso: Number(batfish?.n ?? 0),
    alertasAbertos: Number(alertas?.n ?? 0),
    alertasAlta: Number(alertasAlta?.n ?? 0),
    eventosRecentes,
    mudancas24h: Number(mudancas?.n ?? 0),
    mudancas7d: Number(mudancas7?.n ?? 0),
    saudeAmbiente,
    dispositivosPorFabricante,
    incidentesPorSeveridade,
    incidentesEmAndamento,
    mudancasEmAndamento,
    backupStatus,
    ultimosBackups,
    topologiaSites,
    variacao: {
      // Inventário não tem snapshot histórico — variação omitida (null).
      dispositivos: { pct: null, atual: cobertura.dispositivos, anterior: cobertura.dispositivos },
      incidentes: variacao(Number(inc24?.n ?? 0), Number(incAnt?.n ?? 0)),
      mudancas: variacao(Number(mudancas?.n ?? 0), Number(mudancasAnt?.n ?? 0)),
      alertas: variacao(Number(alertas24?.n ?? 0), Number(alertasAnt?.n ?? 0)),
    },
  };
}
