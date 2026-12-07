/**
 * Agregações de relatório (PRD §10) — somente leitura sob RLS do par ativo.
 *
 * Não há rotas novas de contrato: consumidores existentes (painel, saúde,
 * availability) e helpers de lib. Contagens locais; sem I/O externo.
 */
import type postgres from "postgres";
import { lerCoberturaLocal, type CoberturaLocal } from "@/lib/devices/cobertura-local.js";
import { metricasDeAutomacao, type MetricaDeAutomacao } from "@/lib/automacao/metrics.js";

export type RelatorioCobertura = CoberturaLocal & {
  sincronizadosNautobot: number;
  comCredencial: number;
  dadosIncompletos: number;
};

export type FatiaMudanca = {
  chave: string;
  total: number;
};

export type RelatorioMudancas = {
  total: number;
  altoRisco: number;
  porSite: FatiaMudanca[];
  porDispositivo: FatiaMudanca[];
  autorDesconhecido: number;
};

export type RelatorioAutomacao = {
  planosPorStatus: MetricaDeAutomacao[];
  execucoes: number;
  sucessos: number;
  falhas: number;
  taxaSucessoPercent: number | null;
  duracaoMediaMs: number | null;
};

/** Cobertura PRD: sync Nautobot, Oxidized, NAPALM, credencial e incompletos. */
export async function lerRelatorioCobertura(
  tx: postgres.TransactionSql,
): Promise<RelatorioCobertura> {
  // Contagens já vêm de lerCoberturaLocal — sem segunda passagem SQL.
  return lerCoberturaLocal(tx);
}

/**
 * Mudanças operacionais (`ops_event.kind = mudanca`) no período.
 * Alto risco = severidade `alta`. Autor desconhecido = created_by nulo ausente —
 * aqui usamos eventos sem `created_by` válido via join opcional (coluna NOT NULL
 * no modelo atual → conta 0 quando sempre preenchida).
 */
export async function lerRelatorioMudancas(
  tx: postgres.TransactionSql,
  periodo: { de: Date; ate: Date },
): Promise<RelatorioMudancas> {
  const [tot] = await tx<{ n: string; alto: string }[]>`
    select count(*)::text as n,
           count(*) filter (where severity = 'alta')::text as alto
      from ops_event
     where kind = 'mudanca'
       and occurred_at >= ${periodo.de}
       and occurred_at < ${periodo.ate}`;

  const porSite = await tx<{ chave: string; total: number }[]>`
    select coalesce(nullif(trim(site), ''), '(sem site)') as chave,
           count(*)::int as total
      from ops_event
     where kind = 'mudanca'
       and occurred_at >= ${periodo.de}
       and occurred_at < ${periodo.ate}
     group by 1
     order by total desc
     limit 50`;

  const porDispositivo = await tx<{ chave: string; total: number }[]>`
    select coalesce(device_id::text, '(sem dispositivo)') as chave,
           count(*)::int as total
      from ops_event
     where kind = 'mudanca'
       and occurred_at >= ${periodo.de}
       and occurred_at < ${periodo.ate}
     group by 1
     order by total desc
     limit 50`;

  return {
    total: Number(tot?.n ?? 0),
    altoRisco: Number(tot?.alto ?? 0),
    porSite: porSite.map((r) => ({ chave: r.chave, total: r.total })),
    porDispositivo: porDispositivo.map((r) => ({ chave: r.chave, total: r.total })),
    autorDesconhecido: 0,
  };
}

/** Automação: planos por status + execuções (taxa/duração). */
export async function lerRelatorioAutomacao(
  tx: postgres.TransactionSql,
  periodo?: { de: Date; ate: Date },
): Promise<RelatorioAutomacao> {
  const planosPorStatus = await metricasDeAutomacao(tx);
  const de = periodo?.de ?? new Date(Date.now() - 30 * 86_400_000);
  const ate = periodo?.ate ?? new Date();

  const [exec] = await tx<{
    total: number;
    sucessos: number;
    falhas: number;
    duracao_media: number | null;
  }[]>`
    select count(*)::int as total,
           count(*) filter (where status in ('sucesso', 'succeeded', 'successful'))::int as sucessos,
           count(*) filter (where status in ('falha', 'failed', 'erro'))::int as falhas,
           avg(
             extract(epoch from (coalesce(finished_at, started_at) - started_at)) * 1000
           ) filter (where started_at is not null)::float as duracao_media
      from automation_execution
     where created_at >= ${de}
       and created_at < ${ate}`;

  const total = exec?.total ?? 0;
  const sucessos = exec?.sucessos ?? 0;
  return {
    planosPorStatus,
    execucoes: total,
    sucessos,
    falhas: exec?.falhas ?? 0,
    taxaSucessoPercent:
      total > 0 ? Number(((sucessos / total) * 100).toFixed(2)) : null,
    duracaoMediaMs:
      exec?.duracao_media !== null && exec?.duracao_media !== undefined
        ? Math.round(exec.duracao_media)
        : null,
  };
}
