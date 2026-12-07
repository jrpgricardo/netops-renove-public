import type postgres from "postgres";
import { payloadHash, VERSAO_CANONICA } from "@/lib/audit/canonical.js";

/**
 * T165 · Drenagem dos alertas pendentes para a trilha (FR-021, FR-043, FR-047).
 *
 * Um alerta emitido enquanto a trilha estava fora não tem evento de auditoria —
 * não poderia ter, seria circular (T164). Quando a trilha volta, a drenagem
 * leva o registro.
 *
 * **A LACUNA FICA VISÍVEL.** O evento é gravado agora, mas descreve algo que
 * aconteceu antes; `occurred_at` recebe o momento da OCORRÊNCIA e os parâmetros
 * carregam o intervalo em que a trilha esteve fora. Uma trilha sem buraco
 * aparente, mas com buraco real, é pior que uma lacuna visível: quem investiga
 * confia na continuidade e conclui que nada houve.
 *
 * **Idempotente pelo mesmo `event_id`.** Drenar duas vezes não duplica — o
 * índice único de `audit_log.event_id` recusaria a segunda, e aqui a limpeza da
 * marca acontece na MESMA transação da gravação: ou os dois, ou nenhum. Limpar
 * antes deixaria o alerta sem evento e sem marca, invisível para sempre.
 */

export type ResultadoDrenagem = {
  drenados: number;
  /** Intervalo coberto, para que a consulta possa mostrar a lacuna. */
  lacunaDe: Date | null;
  lacunaAte: Date | null;
};

type Pendente = {
  id: string;
  org_id: string | null;
  environment_id: string | null;
  component: string;
  severity: string;
  runbook_ref: string;
  correlation_id: string;
  first_seen_at: Date;
  audit_event_id: string | null;
};

/**
 * Leva à trilha os alertas com `audit_pending`. Devolve quantos e o intervalo.
 *
 * O `event_id` usado é o que o alerta já carrega desde a emissão. Um alerta
 * pendente sem `event_id` é o caso da migração 0013 (`audit_pending` exige
 * `audit_event_id` nulo), e por isso o id é gerado aqui — mas gerado uma vez e
 * gravado no alerta na mesma transação, para que a segunda drenagem encontre o
 * mesmo valor.
 */
export async function drenarAlertas(
  tx: postgres.TransactionSql,
  gerarEventId: () => string,
): Promise<ResultadoDrenagem> {
  const pendentes = await tx<Pendente[]>`
    select id, org_id, environment_id, component, severity, runbook_ref,
           correlation_id, first_seen_at, audit_event_id
      from alert
     where audit_pending = true
     order by first_seen_at
     for update`;

  if (pendentes.length === 0) {
    return { drenados: 0, lacunaDe: null, lacunaAte: null };
  }

  const agora = new Date();
  let drenados = 0;

  for (const alerta of pendentes) {
    const eventId = alerta.audit_event_id ?? gerarEventId();

    const params = {
      component: alerta.component,
      severity: alerta.severity,
      runbook_ref: alerta.runbook_ref,
      // A lacuna, explícita: entre a ocorrência e o registro, a trilha esteve
      // indisponível. Sem estes campos, o evento pareceria apenas atrasado.
      gap_from: alerta.first_seen_at.toISOString(),
      gap_to: agora.toISOString(),
      gap_seconds: Math.round((agora.getTime() - alerta.first_seen_at.getTime()) / 1000),
    };

    // Os TRÊS campos de identidade andam juntos (0011): `event_id` sem
    // `payload_hash` viola a restrição, e com razão — um id sem conteúdo
    // verificável não permite distinguir reenvio de adulteração. O hash é o
    // mesmo da ingestão (T182), sobre a forma canônica.
    const hash = payloadHash({
      action: "alert.raised",
      outcome: "sucesso",
      occurred_at: alerta.first_seen_at.toISOString(),
      correlation_id: alerta.correlation_id,
      target_type: "alert",
      target_id: alerta.id,
      params_masked: params,
    });

    // SEM `on conflict`. Duas razões, e a primeira só apareceu ao rodar sob o
    // papel de PRODUÇÃO (B-015, 2026-08-30):
    //
    //   1. `ON CONFLICT` precisa LER para detectar o conflito, e a leitura passa
    //      pela cláusula `USING` da política — que desde a 0015 é restrita ao par
    //      corrente, de propósito. Evento de sistema não é legível por sessão de
    //      tenant, então a detecção era negada e a drenagem inteira falhava com
    //      "new row violates row-level security policy". Nos testes anteriores
    //      isso não apareceu porque eles gravavam pelo papel dono, que no
    //      contêiner é SUPERUSUÁRIO e ignora RLS.
    //
    //   2. Ele defendia um cenário que não existe: "gravou o evento e caiu antes
    //      de limpar a marca". As duas operações estão na MESMA transação — ou
    //      as duas aconteceram, ou nenhuma. A idempotência vem do
    //      `audit_pending` combinado com o `for update` acima: uma segunda
    //      drenagem concorrente espera o lock e encontra a marca já limpa.
    //
    // O índice único de `event_id` continua como última barreira. Sem
    // `ON CONFLICT`, ele levanta em vez de engolir — e um evento duplicado na
    // trilha é exatamente o tipo de coisa que deve gritar.
    await tx`
      insert into audit_log
        (org_id, environment_id, actor_id, action, target_type, target_id,
         outcome, params_masked, correlation_id, occurred_at, retention_until,
         event_id, payload_hash, payload_schema_version)
      values
        (${alerta.org_id}, ${alerta.environment_id}, null,
         'alert.raised', 'alert', ${alerta.id}, 'sucesso',
         ${tx.json(params)},
         ${alerta.correlation_id},
         -- Lido do PRÓPRIO alerta, em SQL: timestamptz tem microssegundos e o
         -- Date do JavaScript só milissegundos. Passar o valor de volta pelo
         -- driver truncaria o horário da ocorrência — pouco, mas o suficiente
         -- para o evento deixar de coincidir com o alerta que ele descreve.
         (select first_seen_at from alert where id = ${alerta.id}),
         now() + interval '90 days',
         ${eventId}, ${hash}, ${String(VERSAO_CANONICA)})`;

    // MESMA transação: ou o evento e a limpeza da marca, ou nenhum dos dois.
    await tx`
      update alert
         set audit_pending = false, audit_event_id = ${eventId}
       where id = ${alerta.id}`;
    drenados += 1;
  }

  return {
    drenados,
    lacunaDe: pendentes[0]!.first_seen_at,
    lacunaAte: agora,
  };
}
