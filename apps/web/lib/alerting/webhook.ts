import type postgres from "postgres";
import { lerAllowlist, validarDestino } from "./allowlist.js";
import { montarPayload, classificarErro, atrasoDaTentativa, type TipoDeErro } from "./payload.js";
import { CABECALHO_ASSINATURA, type AssinadorWebhook } from "./signer.js";

/**
 * T166 · Entrega de alerta por webhook (FR-043, ADR-0011).
 *
 * Quatro garantias, e cada uma existe por um motivo nomeado:
 *
 *   ALLOWLIST      — o webhook é a primeira saída de rede iniciada pela
 *                    plataforma. Apontado para qualquer host, é exfiltração com
 *                    outro nome. Destino fora da lista NÃO é enviado.
 *   HTTPS          — um alerta em texto claro na rede do cliente diz a quem
 *                    escuta qual componente caiu e quando.
 *   SANITIZAÇÃO    — metadado de alerta e nada mais, pela mesma lista de
 *                    permissão que a trilha usa.
 *   ASSINATURA     — feita pelo cofre, com chave que não sai de lá.
 *
 * **Desistir não apaga o alerta.** Depois da última tentativa o estado vira
 * `desistiu` e o alerta permanece no painel: quem investiga um alerta perdido
 * precisa distinguir "não houve alerta" de "houve e não chegou".
 *
 * **Alerta de escopo de sistema não sai por webhook de tenant nenhum.** Ele não
 * tem organização, e entregá-lo ao endpoint de um cliente contaria a ele sobre
 * a infraestrutura que serve os outros.
 */

export type ResultadoEntrega = {
  endpointId: string;
  tentativa: number;
  estado: "entregue" | "falhou" | "desistiu" | "nao_enviado";
  httpStatus: number | null;
  erro: TipoDeErro | null;
  motivo?: string;
};

type Endpoint = {
  id: string;
  url: string;
  secret_ref: string;
  timeout_ms: number;
  max_attempts: number;
};

type AlertaParaEnviar = {
  id: string;
  org_id: string | null;
  environment_id: string | null;
  component: string;
  severity: string;
  state: string;
  runbook_ref: string;
  first_seen_at: Date;
};

/**
 * Envia UMA tentativa a cada destino ativo do par do alerta.
 *
 * Uma tentativa por chamada, e não o laço inteiro: o backoff chega a 16
 * segundos, e segurar uma transação de banco por esse tempo é pior do que
 * qualquer coisa que a retentativa resolve. Quem agenda a próxima é o
 * chamador, com `next_attempt_at`.
 */
export async function entregarAlerta(
  tx: postgres.TransactionSql,
  alertaId: string,
  deps: {
    assinador: AssinadorWebhook;
    fetchImpl?: typeof fetch;
    allowlist?: string[];
    instalacao?: string;
  },
): Promise<ResultadoEntrega[]> {
  const [alerta] = await tx<AlertaParaEnviar[]>`
    select id, org_id, environment_id, component, severity, state, runbook_ref, first_seen_at
      from alert where id = ${alertaId}`;
  if (!alerta) return [];

  if (alerta.org_id === null) {
    // Escopo de SISTEMA: sem organização, não há endpoint de tenant a quem
    // entregar — e entregar a um deles contaria a esse cliente sobre a
    // infraestrutura que serve os outros. Ele aparece no painel administrativo.
    return [];
  }

  const endpoints = await tx<Endpoint[]>`
    select id, url, secret_ref, timeout_ms, max_attempts
      from webhook_endpoint
     where status = 'ativo'
       and org_id = ${alerta.org_id}
       and environment_id = ${alerta.environment_id}`;

  const allowlist = deps.allowlist ?? lerAllowlist();
  const resultados: ResultadoEntrega[] = [];

  for (const endpoint of endpoints) {
    const [ultima] = await tx<{ attempt: number }[]>`
      select attempt from webhook_delivery
       where alert_id = ${alerta.id} and endpoint_id = ${endpoint.id}
       order by attempt desc limit 1`;
    const tentativa = (ultima?.attempt ?? 0) + 1;

    if (tentativa > endpoint.max_attempts) {
      resultados.push({
        endpointId: endpoint.id, tentativa: tentativa - 1,
        estado: "desistiu", httpStatus: null, erro: null,
      });
      continue;
    }

    const veredito = validarDestino(endpoint.url, allowlist);
    if (!veredito.ok) {
      // Falha fechada: um destino que saiu da allowlist depois de cadastrado
      // deixa de receber. Registrar como `desistiu` é honesto — não vamos
      // tentar de novo, e o alerta segue no painel.
      await gravar(tx, alerta, endpoint, tentativa, "desistiu", null, "recusado", null);
      resultados.push({
        endpointId: endpoint.id, tentativa, estado: "desistiu",
        httpStatus: null, erro: "recusado", motivo: veredito.motivo,
      });
      continue;
    }

    const payload = montarPayload({
      alert_id: alerta.id,
      component: alerta.component,
      severity: alerta.severity,
      state: alerta.state,
      scope: "organizacao",
      first_seen_at: alerta.first_seen_at,
      runbook_ref: alerta.runbook_ref,
      installation: deps.instalacao ?? null,
    });
    const corpo = JSON.stringify(payload);

    let assinatura: string;
    try {
      assinatura = await deps.assinador.assinar(endpoint.secret_ref, corpo);
    } catch {
      // Sem assinatura, NÃO enviamos. Um alerta sem assinatura é indistinguível
      // de um forjado, e ensinar o receptor a aceitar os dois destrói a
      // garantia para sempre.
      await gravar(tx, alerta, endpoint, tentativa, "falhou", null, "recusado", tentativa);
      resultados.push({
        endpointId: endpoint.id, tentativa, estado: "falhou",
        httpStatus: null, erro: "recusado", motivo: "assinatura_indisponivel",
      });
      continue;
    }

    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), endpoint.timeout_ms);
    try {
      const r = await (deps.fetchImpl ?? fetch)(endpoint.url, {
        method: "POST",
        headers: { "content-type": "application/json", [CABECALHO_ASSINATURA]: assinatura },
        body: corpo,
        signal: controle.signal,
      });

      if (r.ok) {
        await gravar(tx, alerta, endpoint, tentativa, "entregue", r.status, null, null);
        resultados.push({
          endpointId: endpoint.id, tentativa, estado: "entregue",
          httpStatus: r.status, erro: null,
        });
      } else {
        const ultimo = tentativa >= endpoint.max_attempts;
        await gravar(
          tx, alerta, endpoint, tentativa,
          ultimo ? "desistiu" : "falhou", r.status, "recusado", ultimo ? null : tentativa,
        );
        resultados.push({
          endpointId: endpoint.id, tentativa,
          estado: ultimo ? "desistiu" : "falhou", httpStatus: r.status, erro: "recusado",
        });
      }
    } catch (e) {
      const kind = classificarErro(e);
      const ultimo = tentativa >= endpoint.max_attempts;
      await gravar(
        tx, alerta, endpoint, tentativa,
        ultimo ? "desistiu" : "falhou", null, kind, ultimo ? null : tentativa,
      );
      resultados.push({
        endpointId: endpoint.id, tentativa,
        estado: ultimo ? "desistiu" : "falhou", httpStatus: null, erro: kind,
      });
    } finally {
      clearTimeout(relogio);
    }
  }

  return resultados;
}

async function gravar(
  tx: postgres.TransactionSql,
  alerta: AlertaParaEnviar,
  endpoint: Endpoint,
  tentativa: number,
  estado: "entregue" | "falhou" | "desistiu" | "pendente",
  httpStatus: number | null,
  erro: TipoDeErro | null,
  agendarApos: number | null,
): Promise<void> {
  await tx`
    insert into webhook_delivery
      (org_id, environment_id, alert_id, endpoint_id, attempt, state,
       http_status, error_kind, next_attempt_at)
    values (${alerta.org_id}, ${alerta.environment_id}, ${alerta.id}, ${endpoint.id},
            ${tentativa}, ${estado}, ${httpStatus}, ${erro},
            ${agendarApos === null
              ? null
              : tx`now() + (${String(atrasoDaTentativa(agendarApos))} || ' milliseconds')::interval`})`;
}
