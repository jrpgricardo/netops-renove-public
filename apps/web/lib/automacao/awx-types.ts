import type { ExecutionStatus } from "./types.js";

/**
 * DTOs do motor AWX (ADR-0029) e do callback interno (ADR-0030).
 * Nenhum campo aqui carrega valor de segredo — o valor vive só em memória
 * no secret-bridge de launch (D-5-B-10 A).
 */

export type AwxLaunchRequest = {
  /** Job template catalogado em `automation_playbook.awx_job_template_id`. */
  jobTemplateId: string;
  /** Variáveis NÃO secretas enviadas ao AWX (nunca persistidas com senha). */
  extraVars: Record<string, unknown>;
  /**
   * Credencial de equipamento resolvida pelo bridge — só atravessa o HTTP
   * de launch em memória. O cliente NÃO devolve nem registra este campo.
   */
  deviceSecret?: { authMethod: string; fields: Record<string, string> };
  /**
   * Claim exclusiva de callback AWX (Opção A · T1043/T1075): JWT com
   * `purpose=awx_callback`, aud própria e `execution_id` bindado. Atravessa
   * o launch em memória — o cliente NÃO devolve nem registra o token.
   */
  callbackClaim?: string;
  /** Idempotência / correlação NetOps → AWX. */
  limit?: string;
};

export type AwxLaunchResult = {
  jobId: string;
};

export type AwxClientErrorCode =
  | "awx_nao_configurado"
  | "awx_indisponivel"
  | "job_template_inexistente"
  | "job_nao_encontrado"
  | "resposta_invalida";

export class AwxClientError extends Error {
  constructor(readonly codigo: AwxClientErrorCode) {
    super(codigo);
    this.name = "AwxClientError";
  }
}

/** Corpo do callback OpenAPI `AwxCallback`. `org_id` é alegação ignorável. */
export type AwxCallbackBody = {
  execution_id: string;
  awx_job_id: string;
  status: ExecutionStatus;
  partial_targets?: Record<string, unknown> | null;
  /** Se presente, MUST ser ignorado (SR-099 / D-5-B-09 A). */
  org_id?: string | undefined;
};

/** Leitura de um job já identificado. Não carrega `extra_vars` nem segredo. */
export type AwxJobLeitura =
  | { tipo: "identificado"; id: string; executionId: string | null }
  | { tipo: "ausente" }
  | { tipo: "ambiguo" };

export type AwxClient = {
  assertJobTemplateExists: (jobTemplateId: string) => Promise<void>;
  launch: (pedido: AwxLaunchRequest) => Promise<AwxLaunchResult>;
  /**
   * GET `/api/v2/jobs/{id}/` quando o id já é conhecido.
   * Ausente no tipo para não quebrar clientes que só lançam.
   */
  obterJob?: (jobId: string) => Promise<AwxJobLeitura>;
};
