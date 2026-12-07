import type postgres from "postgres";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { resolverSegredoParaVerificacao } from "./secret-bridge.js";
import type { Ator } from "./types.js";
import { CanalDoWorkerError, clienteMtls, type ClienteDoWorker } from "./worker-client.js";

/**
 * T324/T325 · Orquestração da verificação (FR-028, FR-030, FR-045, FR-047).
 *
 * **O resultado e o evento entram na MESMA transação.** Um resultado gravado
 * sem evento não prova que alguém verificou — e a pergunta que uma investigação
 * faz não é "qual era o estado", é "quem mandou verificar e quando". Falhar ao
 * registrar reverte a verificação inteira.
 *
 * **A chamada ao worker acontece FORA da transação**, e de propósito: segurar
 * uma transação aberta durante uma requisição de rede a um sistema de terceiro
 * prenderia uma conexão do pool pelo tempo do timeout do cliente. Com o
 * conector lento, o pool esvazia e a plataforma inteira para — pelo conector de
 * um cliente. O que a transação abraça é a resolução do segredo, a gravação do
 * resultado e o evento; a viagem fica no meio, e uma falha nela vira estado.
 */

export const ESTADOS = [
  "disponivel",
  "indisponivel",
  "erro_tls",
  "falha_autenticacao",
  "autorizacao_insuficiente",
  "resposta_invalida",
  "tempo_limite",
] as const;
export type EstadoDeConector = (typeof ESTADOS)[number];

/** FR-045: a terceira falha consecutiva alerta. A segunda não. */
export const FALHAS_PARA_ALERTAR = 3;

export type ResultadoDaVerificacao = {
  connectorId: string;
  estado: EstadoDeConector;
  duracaoMs: number;
  erroSanitizado: string | null;
  falhasConsecutivas: number;
  alertaAberto: boolean;
  alertaResolvido: boolean;
};

export type Recusa = { recusado: true; motivo: string };

function estadoValido(v: string): v is EstadoDeConector {
  return (ESTADOS as readonly string[]).includes(v);
}

/**
 * Emite a claim que autoriza a verificação no worker.
 *
 * O escopo entra na claim **assinada** (T216): é dela que o worker tira a
 * organização e o ambiente. Mandá-lo no corpo devolveria ao cliente o poder de
 * escolher de quem é o conector.
 */
export type EmissorDeClaim = (contexto: {
  escopo: Scope;
  correlationId: string;
}) => Promise<string>;

export async function verificarConector(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
  emitirClaimDoServico: EmissorDeClaim,
  cliente: ClienteDoWorker = clienteMtls,
): Promise<ResultadoDaVerificacao | Recusa> {
  // ---- Fase 1: guardas e resolução do segredo, em transação.
  //
  // A ponte DEVOLVE a recusa; não a lança. Uma exceção aqui reverteria a
  // transação e levaria junto o evento da negativa — o defeito que o teste de
  // integração pegou e que a Constitution nomeia.
  const desfecho = await sql.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
    await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
    return resolverSegredoParaVerificacao(tx, escopo, ator, correlationId, connectorId);
  });
  if (!desfecho.ok) return { recusado: true, motivo: desfecho.motivo };
  const alvo = desfecho.alvo;

  // ---- Fase 2: a viagem. Fora de transação, com o segredo só em memória.
  let estado: EstadoDeConector;
  let duracaoMs: number;
  let erroSanitizado: string | null;

  try {
    const claim = await emitirClaimDoServico({ escopo, correlationId });
    const inicio = Date.now();
    const r = await cliente({
      claim,
      kind: alvo.kind,
      baseUrl: alvo.baseUrl,
      segredo: alvo.segredo,
      timeoutMs: alvo.timeoutMs,
    });
    estado = estadoValido(r.state) ? r.state : "resposta_invalida";
    duracaoMs = r.durationMs > 0 ? r.durationMs : Date.now() - inicio;
    erroSanitizado = estado === "disponivel" ? null : (r.sanitizedError ?? mensagemPadrao(estado));
  } catch (erro) {
    // Falha do CANAL INTERNO não é estado do conector do cliente. Registrá-la
    // como `indisponivel` diria que o Nautobot do cliente caiu quando o que
    // caiu foi a nossa fronteira — e mandaria o cliente investigar de graça.
    if (erro instanceof CanalDoWorkerError) {
      return { recusado: true, motivo: `canal_interno:${erro.motivo}` };
    }
    throw erro;
  }

  // ---- Fase 3: resultado, contador, alerta e evento — tudo na MESMA transação.
  return sql.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
    await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;

    // T338 · O prazo é calculado NA GRAVAÇÃO, a partir da política vigente —
    // como em `recordAudit`. Calculá-lo no descarte julgaria um registro antigo
    // pela política de hoje, e encurtar retroativamente o que já está guardado é
    // usar retenção para contornar imutabilidade (SR-009).
    const [politica] = await tx<{ dias: number }[]>`
      select coalesce(
        (select retention_days from retention_policy
          where org_id = ${escopo.orgId} and scope_kind = 'connector_check'),
        (select retention_days from organization where id = ${escopo.orgId}),
        90
      ) as dias`;
    const dias = politica?.dias ?? 90;

    await tx`
      insert into connector_check
        (org_id, environment_id, connector_id, state, duration_ms, sanitized_error,
         correlation_id, retention_until)
      values (${escopo.orgId}, ${escopo.environmentId}, ${connectorId}, ${estado},
              ${duracaoMs}, ${erroSanitizado}, ${correlationId},
              now() + make_interval(days => ${dias}))`;

    const bom = estado === "disponivel";
    const [linha] = await tx<{ consecutive_failures: number }[]>`
      update connector set
        consecutive_failures = ${bom ? tx`0` : tx`consecutive_failures + 1`},
        last_check_at = now(),
        last_state = ${estado},
        updated_at = now()
      where id = ${connectorId}
      returning consecutive_failures`;

    const falhas = linha?.consecutive_failures ?? 0;

    let alertaAberto = false;
    let alertaResolvido = false;

    // A terceira falha ABRE. A quarta não abre outra: `emitirAlerta` é
    // idempotente por (componente, assunto, escopo) enquanto o alerta estiver
    // aberto, e é por isso que o limiar pode ser `>=` sem gerar enxurrada.
    if (!bom && falhas >= FALHAS_PARA_ALERTAR) {
      const alerta = await emitirAlerta(tx, {
        componente: "conector",
        // `erro_tls` e `falha_autenticacao` derrubam a verificação inteira e
        // pedem ação humana; os demais podem ser transitórios do lado do
        // cliente. A severidade reflete isso em vez de tratar tudo igual.
        severidade:
          estado === "erro_tls" || estado === "falha_autenticacao" ? "critico" : "atencao",
        escopo,
        correlationId,
        auditPendente: false,
        assunto: connectorId,
      });
      alertaAberto = alerta.novo;
    }

    // A primeira verificação boa ENCERRA o alerta. Sem isto, o alerta ficaria
    // aberto para sempre e alguém teria de fechá-lo à mão — que é como um
    // painel de alertas vira uma lista que ninguém lê.
    if (bom) {
      const fechados = await tx<{ id: string }[]>`
        update alert set state = 'resolvido', resolved_at = now()
        where component = 'conector' and subject_id = ${connectorId}
          and state <> 'resolvido'
        returning id`;
      alertaResolvido = fechados.length > 0;
    }

    await recordAudit(tx, escopo, {
      action: "connector.check",
      outcome: bom ? "sucesso" : "falha",
      actorId: ator.userId,
      targetType: "connector",
      targetId: connectorId,
      // O erro sanitizado entra; o bruto não existe mais desde o worker.
      params: {
        connector_id: connectorId,
        state: estado,
        duration_ms: String(duracaoMs),
        sanitized_error: erroSanitizado,
      },
      correlationId,
    });

    return {
      connectorId,
      estado,
      duracaoMs,
      erroSanitizado,
      falhasConsecutivas: falhas,
      alertaAberto,
      alertaResolvido,
    };
  });
}

/**
 * Rede de segurança: se o worker devolvesse falha sem texto, a restrição
 * `connector_check_erro_coerente` recusaria a gravação e a verificação inteira
 * se perderia por falta de uma frase.
 */
function mensagemPadrao(estado: EstadoDeConector): string {
  return `verificação terminou em ${estado}; consulte docs/runbooks/conector-indisponivel.md`;
}
