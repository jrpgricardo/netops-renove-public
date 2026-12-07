import type postgres from "postgres";
import { uuidV7 } from "@/lib/audit/uuid7.js";

/**
 * T164 · Emissão de alerta (FR-043, ADR-0011, ADR-0013).
 *
 * **O alerta NÃO depende da trilha.** O alerta que mais importa é o de
 * indisponibilidade da própria trilha; gravá-lo nela seria circular — no exato
 * momento em que ele precisa existir, não poderia ser escrito. Por isso `alert`
 * é tabela própria, e o evento de auditoria correspondente chega depois, pela
 * drenagem (T165), com a lacuna de tempo evidente.
 *
 * **O `event_id` nasce AQUI**, no momento em que o alerta ocorre — não no da
 * drenagem. Gerá-lo na drenagem faria dois envios do mesmo alerta produzirem
 * ids diferentes, e a idempotência desapareceria justamente no caso para o qual
 * ela existe. É UUID v7, ordenável no tempo, como o da ingestão.
 *
 * **Desduplicação por componente enquanto o estado permanece `aberto`**: um
 * componente que oscila gera UM alerta, que muda de estado — não um por
 * oscilação. Alerta que cria ruído é alerta que se aprende a ignorar.
 *
 * T325 · `conector` é o primeiro componente PLURAL: existe um banco e um cofre
 * por instalação, mas vários conectores por ambiente. Por isso a chave de
 * desduplicação passou a incluir `assunto` (0022). Sem ele, o segundo conector
 * a falhar ficaria mudo porque o primeiro já tinha alerta aberto — e o operador
 * concluiria que apenas um está fora.
 */

export type Componente = "trilha" | "cofre" | "worker" | "banco" | "conector";
export type Severidade = "critico" | "atencao";

export type EscopoAlerta = { orgId: string; environmentId: string } | null;

export type Alerta = {
  id: string;
  eventId: string;
  componente: Componente;
  novo: boolean;
  auditPendente: boolean;
};

/** Runbook por componente. Alerta sem runbook é aviso sem instrução (FR-043). */
export const RUNBOOK: Record<Componente, string> = {
  trilha: "docs/runbooks/trilha-indisponivel.md",
  cofre: "docs/runbooks/cofre-indisponivel.md",
  banco: "docs/runbooks/banco-indisponivel.md",
  worker: "docs/runbooks/worker-indisponivel.md",
  conector: "docs/runbooks/conector-indisponivel.md",
};

/**
 * Componentes cujo alerta exige um assunto — os plurais. O banco impõe a mesma
 * regra (`alert_assunto_coerente`); tê-la também aqui devolve um erro legível
 * em vez de uma violação de restrição.
 */
const PLURAIS: ReadonlySet<Componente> = new Set<Componente>(["conector"]);

export class AssuntoDeAlertaError extends Error {
  constructor(readonly motivo: "assunto_exigido" | "assunto_indevido") {
    super(motivo);
    this.name = "AssuntoDeAlertaError";
  }
}

/**
 * Registra a ocorrência. Idempotente por componente e escopo enquanto houver
 * alerta `aberto`.
 *
 * `auditPendente` é decidido por quem chama, e não descoberto aqui: quem detecta
 * a indisponibilidade da trilha é a sondagem, e ela já sabe se a trilha está
 * fora. Tentar gravar para descobrir criaria uma segunda escrita falha no
 * caminho de um incidente.
 */
export async function emitirAlerta(
  tx: postgres.TransactionSql,
  entrada: {
    componente: Componente;
    severidade: Severidade;
    escopo: EscopoAlerta;
    correlationId: string;
    auditPendente: boolean;
    /** Sujeito, para componente plural. `null` nos singulares. */
    assunto?: string | null;
  },
): Promise<Alerta> {
  const orgId = entrada.escopo?.orgId ?? null;
  const environmentId = entrada.escopo?.environmentId ?? null;
  const assunto = entrada.assunto ?? null;

  if (PLURAIS.has(entrada.componente) && assunto === null) {
    throw new AssuntoDeAlertaError("assunto_exigido");
  }
  if (!PLURAIS.has(entrada.componente) && assunto !== null) {
    throw new AssuntoDeAlertaError("assunto_indevido");
  }

  const [aberto] = await tx<{ id: string; audit_event_id: string | null; audit_pending: boolean }[]>`
    select id, audit_event_id, audit_pending
      from alert
     where component = ${entrada.componente}
       and state = 'aberto'
       and subject_id is not distinct from ${assunto}
       and org_id is not distinct from ${orgId}
       and environment_id is not distinct from ${environmentId}
     order by first_seen_at
     limit 1`;

  if (aberto) {
    // Já existe alerta aberto para este componente e escopo: a ocorrência é a
    // mesma situação continuando, não uma nova.
    return {
      id: aberto.id,
      eventId: aberto.audit_event_id ?? "",
      componente: entrada.componente,
      novo: false,
      auditPendente: aberto.audit_pending,
    };
  }

  const eventId = uuidV7();
  const [linha] = await tx<{ id: string }[]>`
    insert into alert
      (org_id, environment_id, component, subject_id, severity, state, audit_pending,
       audit_event_id, runbook_ref, correlation_id)
    values (${orgId}, ${environmentId}, ${entrada.componente}, ${assunto}, ${entrada.severidade},
            'aberto', ${entrada.auditPendente},
            ${entrada.auditPendente ? null : eventId},
            ${RUNBOOK[entrada.componente]}, ${entrada.correlationId})
    returning id`;

  return {
    id: linha!.id,
    eventId,
    componente: entrada.componente,
    novo: true,
    auditPendente: entrada.auditPendente,
  };
}
