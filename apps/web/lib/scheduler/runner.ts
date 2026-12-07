import type postgres from "postgres";
import {
  tomarTrabalho, renovarLease, concluirComSucesso, concluirComFalha,
  deveAlertar, type TipoDeFalha,
} from "./lease.js";

/**
 * T210 · Laço do agendador (B-015, ADR-0015).
 *
 * Chama as duas rotinas que a US3 entregou e ninguém chamava: a drenagem dos
 * alertas pendentes e a retentativa de webhook.
 *
 * **Intervalo de 30 s com jitter de ±20%.** Sem o jitter, N instâncias acordam
 * juntas e disputam o mesmo lease a cada ciclo — o `SKIP LOCKED` resolve a
 * disputa, mas o pico de conexões simultâneas acontece de qualquer jeito, e
 * acontece sempre no mesmo instante.
 *
 * **A renovação corre em paralelo com o trabalho.** Um lote lento não pode
 * perder o lease e ver outra instância assumir enquanto ainda executa.
 */

export const INTERVALO_MS = Number(process.env.SCHEDULER_INTERVAL_MS ?? 30_000);
/** ±20%: suficiente para dispersar, pequeno o bastante para não atrasar nada. */
export const JITTER = 0.2;
/** Renovação a cada 30 s de trabalho, bem dentro do lease de 120 s. */
export const RENOVACAO_MS = Number(process.env.SCHEDULER_RENEW_MS ?? 30_000);

export function proximoIntervalo(aleatorio: () => number = Math.random): number {
  const desvio = (aleatorio() * 2 - 1) * JITTER;
  return Math.round(INTERVALO_MS * (1 + desvio));
}

/** Identificador desta instância. Existe para diagnóstico, não para decisão. */
export function identificarInstancia(env: Partial<Record<string, string>> = process.env): string {
  return env.HOSTNAME ?? env.INSTANCE_ID ?? `pid-${process.pid}`;
}

/**
 * Classifica a falha em categoria fechada.
 *
 * Nunca a mensagem crua: ela pode carregar nome de tabela, endereço de host ou
 * o que um serviço externo resolveu ecoar — e nada disso pertence a uma coluna
 * que alguém vai ler num incidente.
 */
export function classificarFalha(erro: unknown): TipoDeFalha {
  const texto = erro instanceof Error ? `${erro.name} ${erro.message}` : "";
  if (/PostgresError|relation|column|deadlock|connection/i.test(texto)) return "banco";
  if (/vault|cofre|transit/i.test(texto)) return "cofre";
  if (/ECONNREFUSED|ENOTFOUND|fetch failed|timeout|network/i.test(texto)) return "rede";
  return "interno";
}

export type Rotina = {
  nome: string;
  executar: (tx: postgres.TransactionSql) => Promise<void>;
  /**
   * Intervalo mínimo entre execuções deste job, em ms.
   * Quando presente, é usado no lugar de `INTERVALO_MS` para calcular
   * `next_run_at` após cada execução (bem-sucedida ou com falha).
   * Permite que jobs de baixa frequência (ex. expiração de planos a cada 15 min)
   * convivam no mesmo laço de 30 s sem sobrecarga.
   */
  intervalMs?: number;
};

/**
 * Executa uma rotina se o lease permitir. Devolve `false` quando não havia
 * trabalho a fazer — o caso normal na maior parte dos ciclos.
 *
 * Todo o ciclo corre em UMA transação: tomar o lease, executar e concluir. Se o
 * processo cair no meio, nada foi commitado e o lease continua como estava —
 * vencendo sozinho no prazo, sem deixar a rotina executada pela metade.
 */
/**
 * Frequência canônica do job `automation_plan_expire` (D-5-03 · Corte A).
 *
 * TTL dos planos em `aguardando_aprovacao` = 48 h. Rodar a cada 15 min garante
 * que a janela máxima entre a expiração real e a transição para `expirado` seja
 * inferior a 15 min — aceitável e sem overhead de verificar sub-minuto para
 * algo que muda em escala de horas.
 *
 * Nunca ajustar para < 1 min sem revisar o impacto de carga no banco.
 */
export const AUTOMATION_EXPIRE_INTERVAL_MS = 15 * 60 * 1_000; // 15 minutos

/**
 * Frequência canônica do job `automation_execution_timeout` (D-5-B-08 · T962).
 *
 * Timeout de execução = 30 min (`timeout_at`). Rodar a cada 60 s garante que a
 * janela máxima entre o vencimento e a transição para `falhou` / `rollback_falhou`
 * seja inferior a 60 s — aceitável para um limite em escala de meia hora.
 */
export const AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS = 60 * 1_000; // 60 segundos

export async function executarSeElegivel(
  pool: postgres.Sql,
  rotina: Rotina,
  deps: {
    instancia: string;
    aoAlertar?: (nome: string, tipo: TipoDeFalha) => Promise<void>;
    agora?: () => Date;
  },
): Promise<boolean> {
  const agora = deps.agora ?? (() => new Date());

  type Falha = { tipo: TipoDeFalha; consecutivas: number };
  type Desfecho = { tomou: boolean; falha: Falha | null };

  // O desfecho é RETORNADO da transação, e não escrito numa variável de fora: o
  // TypeScript não enxerga atribuição feita dentro do callback assíncrono e
  // estreitaria a variável para `never` no teste que vem depois.
  const desfecho = await pool.begin<Desfecho>(async (tx) => {
    const trabalho = await tomarTrabalho(tx, rotina.nome, deps.instancia, agora());
    if (!trabalho) return { tomou: false, falha: null };

    // Renovação em paralelo: um lote lento não pode perder o lease.
    let falha: Falha | null = null;
    const renovacao = setInterval(() => {
      void pool
        .begin((outra) => renovarLease(outra, rotina.nome, deps.instancia))
        .catch(() => undefined);
    }, RENOVACAO_MS);
    renovacao.unref?.();

    try {
      await rotina.executar(tx);
      const proximo = agora().getTime() + (rotina.intervalMs ?? INTERVALO_MS);
      await concluirComSucesso(
        tx, rotina.nome, deps.instancia,
        new Date(proximo), agora(),
      );
    } catch (erro) {
      const tipo = classificarFalha(erro);
      // A falha é registrada e o lease liberado NA MESMA transação do trabalho.
      // Como o trabalho falhou, não há efeito a preservar — e o registro da
      // falha precisa sobreviver, senão a contagem nunca chega ao alerta.
      const proximoFalha = agora().getTime() + (rotina.intervalMs ?? INTERVALO_MS);
      const consecutivas = await concluirComFalha(
        tx, rotina.nome, deps.instancia, tipo,
        new Date(proximoFalha), agora(),
      );
      falha = { tipo, consecutivas };
    } finally {
      clearInterval(renovacao);
    }

    return { tomou: true, falha };
  });

  // O alerta sai FORA da transação: ele descreve um estado do agendador, e
  // prendê-lo à transação que acabou de falhar o levaria embora no rollback.
  const { tomou, falha } = desfecho;
  if (falha && deveAlertar(falha.consecutivas) && deps.aoAlertar) {
    await deps.aoAlertar(rotina.nome, falha.tipo);
  }

  return tomou;
}

/**
 * T211 · Sobe o laço. Idempotente: chamar duas vezes não duplica.
 *
 * O intervalo é recalculado a cada ciclo — `setTimeout` encadeado, e não
 * `setInterval` — porque o jitter precisa ser sorteado de novo toda vez. Com
 * `setInterval`, o desvio seria sorteado uma vez e a instância continuaria
 * acordando sempre no mesmo instante relativo, que é justamente o que o jitter
 * existe para evitar.
 */
let timer: NodeJS.Timeout | null = null;

export function iniciarAgendador(deps?: {
  pool?: postgres.Sql;
  rotinas?: readonly Rotina[];
  instancia?: string;
}): void {
  if (timer) return;

  const instancia = deps?.instancia ?? identificarInstancia();

  const ciclo = async (): Promise<void> => {
    await executarCiclo(deps?.pool, deps?.rotinas, instancia);
    timer = setTimeout(() => void ciclo(), proximoIntervalo());
    timer.unref?.();
  };

  timer = setTimeout(() => void ciclo(), proximoIntervalo());
  timer.unref?.();
}

/**
 * Um ciclo: visita cada rotina e executa a que estiver elegível.
 *
 * Exportado para ser exercitável sem esperar o temporizador. Um teste que
 * dependesse do relógio real custaria 30 segundos para provar o que este
 * prova em milissegundos, e provaria a mesma coisa.
 */
export async function executarCiclo(
  pool?: postgres.Sql,
  rotinas?: readonly Rotina[],
  instancia: string = identificarInstancia(),
): Promise<void> {
  try {
    const conexao = pool ?? (await import("../db/client.js")).sql;
    const lista = rotinas ?? (await rotinasPadrao());
    for (const rotina of lista) {
      await executarSeElegivel(conexao, rotina, { instancia, aoAlertar: alertarFalhaRepetida });
    }
    // Fora do lease: o lease segura uma transação durante a rotina inteira.
    // A leitura do job, quando o id já está gravado, ocorre antes da retomada
    // e não faz POST. A retomada só dispara `pendente`, em transações curtas.
    const {
      reconciliarIntencoesSomenteLeitura,
      retomarIntencoesRollbackPendentes,
    } = await import("../automacao/rollback-intent.js");
    await reconciliarIntencoesSomenteLeitura(conexao);
    await retomarIntencoesRollbackPendentes(conexao);
  } catch {
    // Um ciclo que falha inteiro NÃO derruba o laço: a instância pode estar sem
    // banco por um momento, e desistir de agendar por causa disso deixaria a
    // drenagem parada mesmo depois de o banco voltar.
  }
}

export function pararAgendador(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** As duas rotinas da US3, ligadas ao que a migração 0017 registrou. */
export async function rotinasPadrao(): Promise<Rotina[]> {
  const { drenarAlertas } = await import("../alerting/drain.js");
  const { uuidV7 } = await import("../audit/uuid7.js");

  return [
    {
      nome: "alert_drain",
      executar: async (tx) => {
        await drenarAlertas(tx, uuidV7);
      },
    },
    {
      nome: "webhook_retry",
      executar: reentregarPendentes,
    },
    {
      nome: "cert_expiry",
      executar: vigiarCertificados,
    },
    {
      nome: "validation_orphan_recovery",
      executar: async (tx) => {
        const { recuperarValidacoesOrfas } = await import("../devices/orphan-recovery.js");
        await recuperarValidacoesOrfas(tx);
      },
    },
    {
      nome: "validation_sc002_metric",
      executar: async (tx) => {
        const { avaliarMetricaSc002 } = await import("../devices/sc002-metric.js");
        await avaliarMetricaSc002(tx);
      },
    },
    {
      nome: "automation_plan_expire",
      // Frequência canônica: 15 min (AUTOMATION_EXPIRE_INTERVAL_MS).
      // TTL dos planos = 48 h; janela máxima de atraso na transição ≤ 15 min.
      intervalMs: AUTOMATION_EXPIRE_INTERVAL_MS,
      executar: async (tx) => {
        const { expireAllPendingPlans } = await import("../automacao/expire.js");
        const { uuidV7 } = await import("../audit/uuid7.js");
        await expireAllPendingPlans(tx, uuidV7());
      },
    },
    {
      nome: "automation_execution_timeout",
      intervalMs: AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS,
      executar: async (tx) => {
        const { timeoutAllPendingExecutions } = await import("../automacao/timeout.js");
        const { uuidV7 } = await import("../audit/uuid7.js");
        await timeoutAllPendingExecutions(tx, uuidV7());
      },
    },
    {
      nome: "napalm_coleta",
      intervalMs: 15 * 60 * 1000,
      executar: async (tx) => {
        const { executarColetaNapalm } = await import("../devices/coleta-agendada.js");
        await executarColetaNapalm(tx);
      },
    },
    {
      nome: "retention_purge",
      // Diário: limpa configs efêmeras de Batfish; discard da trilha permanece no owner SQL.
      intervalMs: 24 * 60 * 60 * 1000,
      executar: async (tx) => {
        const { executarRetentionPurge } = await import("../retention/purge-scheduled.js");
        await executarRetentionPurge(tx);
      },
    },
  ];
}

/**
 * T213 · Avalia as folhas montadas e alerta o que exige ação.
 *
 * Sem `MTLS_CERT_DIR` a rotina não faz nada e NÃO alerta: numa instância que
 * não monta PKI — o caso de desenvolvimento —, alertar sobre certificado
 * ausente seria ruído garantido, e ruído é o que faz alerta ser ignorado.
 */
async function vigiarCertificados(tx: postgres.TransactionSql): Promise<void> {
  const dir = process.env.MTLS_CERT_DIR;
  if (!dir) return;

  const { avaliarFolhas, alertarVencimentos } = await import("../identity/cert-watch.js");
  await alertarVencimentos(tx, avaliarFolhas(dir));
}

/**
 * Falha repetida vira alerta de escopo de sistema.
 *
 * Não duplica: `emitirAlerta` desduplica por componente enquanto o estado
 * permanece `aberto` (T164), e `deveAlertar` só devolve `true` na travessia
 * exata do limite.
 */
export async function alertarFalhaRepetida(nome: string, tipo: TipoDeFalha): Promise<void> {
  const { sql } = await import("../db/client.js");
  const { emitirAlerta } = await import("../alerting/emit.js");

  await sql.begin(async (tx) => {
    await emitirAlerta(tx, {
      // O agendador falhando por causa do banco é indisponibilidade da trilha
      // por outro caminho; por cofre, do cofre. Reportar sempre "banco" mandaria
      // quem investiga para o lugar errado.
      componente: tipo === "cofre" ? "cofre" : "banco",
      severidade: "critico",
      escopo: null,
      correlationId: `agendador-${nome}-${Date.now()}`,
      // Se a trilha for o problema, o evento não pode depender dela.
      auditPendente: tipo === "banco",
    });
  });
}

/**
 * T214 · Reentrega dos webhooks cuja próxima tentativa venceu (FR-043, ADR-0011).
 *
 * Até 2026-08-30 esta rotina era um no-op: `entregarAlerta` existia, tinha teste
 * e nunca era chamada em produção. Um alerta que falhasse na primeira tentativa
 * ficava em `falhou` para sempre, e o painel dizia "não entregue" sobre algo que
 * ninguém tentou de novo.
 *
 * **O assinador é montado só quando há trabalho.** Construí-lo a cada ciclo —
 * quase sempre sem nada a fazer — pagaria conexão com o cofre por nada, trinta
 * vezes por minuto numa instalação ociosa.
 */
async function reentregarPendentes(tx: postgres.TransactionSql): Promise<void> {
  // Alertas com tentativa vencida. `distinct` porque um alerta pode ter mais de
  // um destino, e a reentrega é por ALERTA — `entregarAlerta` percorre os
  // endpoints ativos do par por conta própria.
  const pendentes = await tx<{ alert_id: string }[]>`
    select distinct d.alert_id
      from webhook_delivery d
     where d.state = 'falhou'
       and d.next_attempt_at is not null
       and d.next_attempt_at <= now()
     limit 50`;

  if (pendentes.length === 0) return;

  const { entregarAlerta } = await import("../alerting/webhook.js");
  const { assinadorDoAmbiente } = await import("../alerting/signer.js");
  const assinador = assinadorDoAmbiente();

  for (const { alert_id } of pendentes) {
    // Uma falha de entrega NÃO derruba o lote: os outros alertas seguem. O
    // estado de cada tentativa já fica gravado em `webhook_delivery`.
    await entregarAlerta(tx, alert_id, { assinador }).catch(() => undefined);
  }
}
