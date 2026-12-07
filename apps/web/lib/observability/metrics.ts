import type postgres from "postgres";
import {
  calcularDisponibilidade, orcamentoRestante,
  type Disponibilidade, type Intervalo, type Janela, type Manutencao,
} from "./availability.js";
import { janelasDoPeriodo } from "./maintenance.js";
import { VEREDITOS_FALHA_ACIONAVEL } from "../devices/verdicts.js";

/**
 * T168 · Métricas com limiares por ambiente (FR-038, SC-008).
 *
 * Duas metas, e elas medem coisas diferentes de propósito:
 *
 *   p95 da API interna ≤ 500 ms  — LATÊNCIA
 *   plano de controle   ≥ 99%    — DISPONIBILIDADE
 *   trilha              ≥ 99,9%  — DISPONIBILIDADE (o teto de tudo, ADR-0008)
 *
 * **Latência não conta como indisponibilidade.** Misturar as duas faria uma
 * plataforma lenta e íntegra parecer fora do ar — e uma plataforma fora do ar,
 * mas rápida nos poucos pedidos que responde, parecer saudável.
 *
 * **O p95 EXCLUI o período em que a dependência estava indisponível.** Medir a
 * latência de um pedido que falhou porque o banco não respondia atribui à
 * aplicação um tempo que não é dela, e a meta de latência passa a punir o que
 * a meta de disponibilidade já pune.
 */

export const META_PLANO_DE_CONTROLE = 99;
export const META_TRILHA = 99.9;
export const META_P95_MS = 500;

export type LimiaresDoAmbiente = {
  /** `producao` é mais estrito; laboratório não deve acordar ninguém. */
  disponibilidadeMinima: number;
  p95MaximoMs: number;
};

/**
 * Limiares por tipo de ambiente. Um laboratório com a mesma exigência de
 * produção gera alarme que se aprende a ignorar; e um produção com a exigência
 * de laboratório não protege ninguém.
 */
export function limiaresDe(tipoDeAmbiente: string): LimiaresDoAmbiente {
  return tipoDeAmbiente === "producao" || tipoDeAmbiente === "prod"
    ? { disponibilidadeMinima: META_PLANO_DE_CONTROLE, p95MaximoMs: META_P95_MS }
    : { disponibilidadeMinima: 95, p95MaximoMs: 1500 };
}

export type Percentis = { amostras: number; p50: number | null; p95: number | null };

/**
 * p95 das amostras, excluindo as que caíram em janela de indisponibilidade.
 *
 * Sem interpolação: com poucas amostras, interpolar inventa um valor que
 * nenhuma requisição teve. O índice é o do percentil por posição, que é o que
 * a operação lê como "a 95ª pior".
 */
export function percentis(
  amostras: readonly { em: Date; duracaoMs: number }[],
  indisponibilidades: readonly Intervalo[] = [],
): Percentis {
  const validas = amostras
    .filter(
      (a) =>
        !indisponibilidades.some(
          (i) => a.em.getTime() >= i.de.getTime() && a.em.getTime() < i.ate.getTime(),
        ),
    )
    .map((a) => a.duracaoMs)
    .sort((x, y) => x - y);

  if (validas.length === 0) return { amostras: 0, p50: null, p95: null };
  const em = (p: number) => validas[Math.min(validas.length - 1, Math.ceil(p * validas.length) - 1)]!;
  return { amostras: validas.length, p50: em(0.5), p95: em(0.95) };
}

export type Relatorio = {
  periodo: Intervalo;
  /**
   * T206 · O que a manutenção declarada excluiu, dito em voz alta.
   *
   * Sem isto o relatório diria 100% e não diria por quê — e quem lê não teria
   * como distinguir "não caiu" de "caiu durante manutenção declarada". As duas
   * situações pedem leituras opostas sobre a saúde da plataforma.
   */
  manutencao: {
    janelas: number;
    segundosExcluidos: number;
    /** Rótulo pronto: a tela não precisa reinventar como dizer isto. */
    label: string | null;
    responsaveis: string[];
  };
  planoDeControle: Disponibilidade & { meta: number; dentroDaMeta: boolean; orcamentoSegundos: number };
  trilha: Disponibilidade & { meta: number; dentroDaMeta: boolean; orcamentoSegundos: number };
  latencia: Percentis & { meta: number; dentroDaMeta: boolean };
};

/**
 * Monta o relatório do período a partir dos alertas já registrados.
 *
 * A fonte é `alert`, e não uma tabela de métricas: o alerta já registra quando
 * cada componente caiu e quando voltou. Uma segunda escrita por minuto para
 * alimentar um painel custaria mais do que vale, e criaria uma segunda verdade
 * que poderia divergir da primeira.
 */
export async function relatorioDoPeriodo(
  tx: postgres.TransactionSql,
  periodo: Intervalo,
  janela: Janela,
  opcoes: {
    /**
     * Quando ausente, as janelas são buscadas do escopo ativo (B-014). O
     * parâmetro permanece para que o cálculo continue exercitável sem banco —
     * o que muda com B-014 é quem as busca, não como elas entram na conta.
     */
    manutencoes?: readonly Manutencao[];
    amostrasDeLatencia?: readonly { em: Date; duracaoMs: number }[];
  } = {},
): Promise<Relatorio> {
  const quedas = await tx<{ component: string; de: Date; ate: Date }[]>`
    select component,
           first_seen_at as de,
           -- Alerta ainda ABERTO conta até o fim do período: dizer que acabou
           -- porque ninguém o resolveu seria medir o preenchimento do painel,
           -- não a disponibilidade.
           coalesce(resolved_at, ${periodo.ate}) as ate
      from alert
     where first_seen_at < ${periodo.ate}
       and coalesce(resolved_at, ${periodo.ate}) > ${periodo.de}`;

  const daTrilha = quedas.filter((q) => q.component === "trilha");
  const manutencoes = opcoes.manutencoes ?? (await janelasDoPeriodo(tx, periodo));

  const trilha = calcularDisponibilidade(periodo, janela, daTrilha, manutencoes);
  // A trilha é o TETO: com falha fechada, se ela cai, o plano de controle cai
  // junto (ADR-0008). Por isso as quedas dela entram nas duas contas.
  const plano = calcularDisponibilidade(periodo, janela, quedas, manutencoes);

  const lat = percentis(opcoes.amostrasDeLatencia ?? [], quedas);

  const segundosExcluidos = plano.segundosEmManutencao;

  return {
    periodo,
    manutencao: {
      janelas: manutencoes.length,
      segundosExcluidos,
      label:
        segundosExcluidos > 0
          ? `${Math.round(segundosExcluidos / 60)} min de indisponibilidade excluídos ` +
            `por ${manutencoes.length} janela(s) de manutenção declarada(s)`
          : null,
      // Quem declarou, para que a exclusão seja rastreável a partir do número —
      // e não só a partir da trilha, que exige saber o que procurar.
      responsaveis: [...new Set(manutencoes.map((m) => m.responsavel))],
    },
    planoDeControle: {
      ...plano,
      meta: META_PLANO_DE_CONTROLE,
      dentroDaMeta: plano.percentual >= META_PLANO_DE_CONTROLE,
      orcamentoSegundos: orcamentoRestante(plano, META_PLANO_DE_CONTROLE),
    },
    trilha: {
      ...trilha,
      meta: META_TRILHA,
      dentroDaMeta: trilha.percentual >= META_TRILHA,
      orcamentoSegundos: orcamentoRestante(trilha, META_TRILHA),
    },
    latencia: {
      ...lat,
      meta: META_P95_MS,
      // Sem amostra não é "dentro da meta": não medir não é cumprir.
      dentroDaMeta: lat.p95 !== null && lat.p95 <= META_P95_MS,
    },
  };
}

/**
 * T329 · Métricas POR CONECTOR (FR-046).
 *
 * Expostas onde a disponibilidade da plataforma já é publicada, e **separadas
 * dela**: um conector do cliente fora do ar não pode fazer a meta da instalação
 * cair. Confundir os dois números faria a plataforma pagar pelo servidor de
 * terceiro — e, pior, faria alguém desligar a verificação para "melhorar a
 * disponibilidade".
 *
 * O que se mede por conector: estado atual, duração da última verificação,
 * falhas consecutivas e a proporção de verificações boas no período. A
 * proporção existe porque o estado atual sozinho não distingue um conector
 * estável de um que oscila — e o que oscila é o que consome o operador.
 */
export type MetricaDeConector = {
  connectorId: string;
  kind: string;
  estado: string;
  ultimaVerificacaoEm: Date | null;
  duracaoMs: number | null;
  falhasConsecutivas: number;
  verificacoesNoPeriodo: number;
  proporcaoDisponivel: number | null;
};

export async function metricasDeConectores(
  tx: postgres.TransactionSql,
  periodo: Intervalo,
): Promise<MetricaDeConector[]> {
  // Sem `where org_id`: a RLS recorta pelo par ativo. Um filtro aqui esconderia
  // o dia em que a política parasse de valer, e métrica é justamente onde um
  // vazamento passa despercebido — número não parece dado de cliente.
  const linhas = await tx<
    {
      id: string; kind: string; last_state: string | null; last_check_at: Date | null;
      consecutive_failures: number; total: number; bons: number; ultima_duracao: number | null;
    }[]
  >`
    select c.id, c.kind, c.last_state, c.last_check_at, c.consecutive_failures,
           count(k.id)::int as total,
           count(k.id) filter (where k.state = 'disponivel')::int as bons,
           (select duration_ms from connector_check
             where connector_id = c.id order by checked_at desc limit 1) as ultima_duracao
      from connector c
      left join connector_check k
        on k.connector_id = c.id
       and k.checked_at >= ${periodo.de} and k.checked_at < ${periodo.ate}
     where c.status = 'ativo'
     group by c.id, c.kind, c.last_state, c.last_check_at, c.consecutive_failures
     order by c.kind`;

  return linhas.map((l) => ({
    connectorId: l.id,
    kind: l.kind,
    estado: l.last_state ?? "desconhecido",
    ultimaVerificacaoEm: l.last_check_at,
    duracaoMs: l.ultima_duracao,
    falhasConsecutivas: l.consecutive_failures,
    verificacoesNoPeriodo: l.total,
    // `null` e não `0` quando não houve verificação: "não medimos" e "medimos e
    // deu zero" são fatos diferentes, e apresentá-los igual faria um conector
    // nunca verificado parecer permanentemente fora.
    proporcaoDisponivel: l.total > 0 ? Number(((l.bons / l.total) * 100).toFixed(2)) : null,
  }));
}

/**
 * T446 · Métricas POR DISPOSITIVO (SC-002, FR-013).
 *
 * Mesma família de T329: expostas onde a disponibilidade já é publicada, e
 * separadas dela — um equipamento do cliente fora do ar não pode derrubar a
 * meta da instalação.
 */
export type MetricaDeDispositivo = {
  deviceId: string;
  name: string;
  estado: string;
  ultimaValidacaoEm: Date | null;
  duracaoMs: number | null;
  falhasConsecutivas: number;
  tentativasNoPeriodo: number;
  proporcaoSucesso: number | null;
};

export async function metricasDeDispositivos(
  tx: postgres.TransactionSql,
  periodo: Intervalo,
): Promise<MetricaDeDispositivo[]> {
  const linhas = await tx<
    {
      id: string; name: string; validation_state: string; last_validated_at: Date | null;
      total: number; sucessos: number; ultima_duracao: number | null; falhas_consecutivas: number;
    }[]
  >`
    select d.id, d.name, d.validation_state, d.last_validated_at,
           count(va.id)::int as total,
           count(va.id) filter (where va.verdict = 'success')::int as sucessos,
           (select duration_ms from validation_attempt
             where device_id = d.id and finished_at is not null
             order by started_at desc limit 1) as ultima_duracao,
           (select count(*)::int from validation_attempt va2
             where va2.device_id = d.id and va2.finished_at is not null
               and va2.verdict != 'success'
               and va2.started_at > coalesce(
                 (select max(va3.started_at) from validation_attempt va3
                   where va3.device_id = d.id and va3.verdict = 'success'
                     and va3.finished_at is not null),
                 '1970-01-01'::timestamptz)) as falhas_consecutivas
      from device d
      left join validation_attempt va
        on va.device_id = d.id
       and va.finished_at is not null
       and va.started_at >= ${periodo.de} and va.started_at < ${periodo.ate}
     where d.archived_at is null
     group by d.id, d.name, d.validation_state, d.last_validated_at
     order by d.name`;

  return linhas.map((l) => ({
    deviceId: l.id,
    name: l.name,
    estado: l.validation_state,
    ultimaValidacaoEm: l.last_validated_at,
    duracaoMs: l.ultima_duracao,
    falhasConsecutivas: l.falhas_consecutivas,
    tentativasNoPeriodo: l.total,
    proporcaoSucesso: l.total > 0 ? Number(((l.sucessos / l.total) * 100).toFixed(2)) : null,
  }));
}

/** T535 · Métricas de reconciliação Nautobot por conector (Inc 3A). */
export type MetricaDeReconciliacao = {
  connectorId: string;
  ultimaSyncEm: Date | null;
  ultimaSyncStatus: string | null;
  duracaoMs: number | null;
  importedCount: number;
  linkedCount: number;
  candidatosAbertos: number;
  conflitosAbertos: number;
};

export async function metricasDeReconciliacao(
  tx: postgres.TransactionSql,
): Promise<MetricaDeReconciliacao[]> {
  const linhas = await tx<
    {
      connector_id: string;
      ultima_status: string | null;
      ultima_started: Date | null;
      ultima_finished: Date | null;
      imported_count: number | null;
      linked_count: number | null;
      candidatos_abertos: number;
      conflitos_abertos: number;
    }[]
  >`
    select c.id as connector_id,
           sr.status as ultima_status,
           sr.started_at as ultima_started,
           sr.finished_at as ultima_finished,
           sr.imported_count,
           sr.linked_count,
           coalesce((
             select count(*)::int
               from reconciliation_candidate rc
               join sync_run sr2 on sr2.id = rc.sync_run_id
              where sr2.connector_id = c.id
                and rc.status = 'pending'
           ), 0) as candidatos_abertos,
           coalesce((
             select count(*)::int
               from sync_conflict sc
               join sync_run sr3 on sr3.id = sc.sync_run_id
              where sr3.connector_id = c.id
           ), 0) as conflitos_abertos
      from connector c
      left join lateral (
        select status, started_at, finished_at, imported_count, linked_count
          from sync_run
         where connector_id = c.id
         order by started_at desc
         limit 1
      ) sr on true
     where c.kind = 'nautobot' and c.status = 'ativo'
     order by c.id`;

  return linhas.map((l) => {
    const duracaoMs =
      l.ultima_started && l.ultima_finished
        ? l.ultima_finished.getTime() - l.ultima_started.getTime()
        : null;
    return {
      connectorId: l.connector_id,
      ultimaSyncEm: l.ultima_started,
      ultimaSyncStatus: l.ultima_status,
      duracaoMs,
      importedCount: l.imported_count ?? 0,
      linkedCount: l.linked_count ?? 0,
      candidatosAbertos: l.candidatos_abertos,
      conflitosAbertos: l.conflitos_abertos,
    };
  });
}

/** T456 · SC-002 — meta de classificação acionável (research D10). */
export const META_SC002 = 95;
export const JANELA_SC002_DIAS = 30;

export type MetricaSc002 = {
  periodo: Intervalo;
  numerador: number;
  denominador: number;
  percentual: number | null;
  meta: number;
  dentroDaMeta: boolean;
};

/**
 * SC-002: ≥95% das falhas concluídas caem em categorias acionáveis de FR-013.
 *
 * Denominador: tentativas concluídas com falha (exclui `success` e `interrupted`).
 * Numerador: falhas classificadas em VEREDITOS_FALHA_ACIONAVEL.
 */
export async function calcularMetricaSc002(
  tx: postgres.TransactionSql,
  periodo: Intervalo = {
    de: new Date(Date.now() - JANELA_SC002_DIAS * 86_400_000),
    ate: new Date(),
  },
): Promise<MetricaSc002> {
  const [linha] = await tx<{ numerador: number; denominador: number }[]>`
    select
      count(*) filter (
        where va.verdict = any(${[...VEREDITOS_FALHA_ACIONAVEL]})
      )::int as numerador,
      count(*) filter (
        where va.verdict not in ('success', 'interrupted')
      )::int as denominador
      from validation_attempt va
     where va.finished_at is not null
       and va.started_at >= ${periodo.de}
       and va.started_at < ${periodo.ate}`;

  const numerador = linha?.numerador ?? 0;
  const denominador = linha?.denominador ?? 0;
  const percentual =
    denominador > 0 ? Number(((numerador / denominador) * 100).toFixed(2)) : null;

  return {
    periodo,
    numerador,
    denominador,
    percentual,
    meta: META_SC002,
    dentroDaMeta: percentual === null || percentual >= META_SC002,
  };
}
