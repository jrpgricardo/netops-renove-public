import type {
  AwxClient,
  AwxClientErrorCode,
  AwxJobLeitura,
  AwxLaunchRequest,
  AwxLaunchResult,
} from "./awx-types.js";
import { AwxClientError } from "./awx-types.js";

/**
 * T930 · Cliente AWX **somente na web** (ADR-0029, ADR-0030).
 *
 * - Job template = id catalogado em `automation_playbook` (1:1).
 * - Sem CLI livre; sem cofre no AWX (D-5-B-10 A).
 * - O valor de segredo de equipamento, se presente, vai só no corpo de launch
 *   em memória e **nunca** é devolvido, logado ou anexado ao resultado.
 * - Indisponibilidade → `AwxClientError("awx_indisponivel")` (T935).
 *
 * Configuração: `AWX_BASE_URL` + `AWX_TOKEN` (token de API do serviço AWX —
 * distinto do segredo de equipamento no OpenBao).
 */

type Config = { baseUrl: string; token: string; timeoutMs: number };

function configuracao(env: Partial<Record<string, string>> = process.env): Config {
  const baseUrl = env.AWX_BASE_URL?.replace(/\/$/, "");
  const token = env.AWX_TOKEN;
  if (!baseUrl || !token) throw new AwxClientError("awx_nao_configurado");
  const timeoutMs = Number(env.AWX_TIMEOUT_MS ?? "10000");
  return {
    baseUrl,
    token,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 10_000,
  };
}

function mapearHttp(status: number): AwxClientErrorCode {
  if (status === 404) return "job_template_inexistente";
  return "awx_indisponivel";
}

async function pedidoJson(
  cfg: Config,
  method: string,
  path: string,
  corpo?: unknown,
  ausente?: AwxClientErrorCode,
): Promise<unknown> {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), cfg.timeoutMs);
  let resposta: Response;
  try {
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/json",
        ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      signal: controle.signal,
    };
    if (corpo !== undefined) init.body = JSON.stringify(corpo);
    resposta = await fetch(`${cfg.baseUrl}${path}`, init);
  } catch {
    throw new AwxClientError("awx_indisponivel");
  } finally {
    clearTimeout(relogio);
  }

  if (!resposta.ok) {
    if (resposta.status === 404 && ausente) throw new AwxClientError(ausente);
    throw new AwxClientError(mapearHttp(resposta.status));
  }

  if (resposta.status === 204) return null;
  const texto = await resposta.text();
  if (!texto) return null;
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    throw new AwxClientError("resposta_invalida");
  }
}

/**
 * Monta o corpo de launch. O segredo entra sob chave efêmera e **não** mistura
 * com `extra_vars` que o chamador possa persistir depois.
 */
export function montarCorpoLaunch(pedido: AwxLaunchRequest): Record<string, unknown> {
  const corpo: Record<string, unknown> = {
    extra_vars: { ...pedido.extraVars },
  };
  if (pedido.limit) corpo.limit = pedido.limit;
  if (pedido.deviceSecret) {
    // Canal AWX: injeção pontual. Nunca ecoar em logs/resultados.
    const fields = pedido.deviceSecret.fields;
    if (pedido.deviceSecret.authMethod === "https_basic") {
      corpo.credential_injection = {
        auth_method: pedido.deviceSecret.authMethod,
        fields: { username: fields.username ?? "", password: fields.password ?? "" },
      };
    } else {
      const secret =
        fields.token ?? fields.password ?? fields.private_key ?? Object.values(fields)[0] ?? "";
      corpo.credential_injection = {
        auth_method: pedido.deviceSecret.authMethod,
        secret,
      };
    }
  }
  if (pedido.callbackClaim) {
    // Claim de callback (T1043) — só em voo; semSegredo remove se ecoar.
    corpo.callback_claim = pedido.callbackClaim;
  }
  return corpo;
}

/** Remove qualquer vestígio de segredo de um objeto (T936). */
export function semSegredo<T extends Record<string, unknown>>(obj: T): T {
  const proibido = /password|secret|token|private_key|credential_injection|callback_claim/i;
  const limpo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (proibido.test(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      limpo[k] = semSegredo(v as Record<string, unknown>);
    } else {
      limpo[k] = v;
    }
  }
  return limpo as T;
}

export function criarClienteAwx(
  env: Partial<Record<string, string>> = process.env,
): AwxClient {
  return {
    async assertJobTemplateExists(jobTemplateId: string): Promise<void> {
      const cfg = configuracao(env);
      await pedidoJson(cfg, "GET", `/api/v2/job_templates/${encodeURIComponent(jobTemplateId)}/`);
    },

    async launch(pedido: AwxLaunchRequest): Promise<AwxLaunchResult> {
      const cfg = configuracao(env);
      const bruto = await pedidoJson(
        cfg,
        "POST",
        `/api/v2/job_templates/${encodeURIComponent(pedido.jobTemplateId)}/launch/`,
        montarCorpoLaunch(pedido),
      );
      const jobId = extrairJobId(bruto);
      if (!jobId) throw new AwxClientError("resposta_invalida");
      // Resultado mínimo: sem eco do corpo de launch (que pode ter segredo).
      return { jobId };
    },

    async obterJob(jobId: string): Promise<AwxJobLeitura> {
      const cfg = configuracao(env);
      try {
        const bruto = await pedidoJson(
          cfg,
          "GET",
          `/api/v2/jobs/${encodeURIComponent(jobId)}/`,
          undefined,
          "job_nao_encontrado",
        );
        return interpretarJob(jobId, bruto);
      } catch (erro) {
        if (erro instanceof AwxClientError && erro.codigo === "job_nao_encontrado") {
          return { tipo: "ausente" };
        }
        throw erro;
      }
    },
  };
}

/**
 * Um GET por id devolve um job, ou não devolve. Lista com mais de um item,
 * ou id diferente do pedido, é ambígua. `extra_vars` não sai daqui: só
 * `execution_id`, se for string.
 */
export function interpretarJob(pedidoId: string, bruto: unknown): AwxJobLeitura {
  if (!bruto || typeof bruto !== "object") return { tipo: "ausente" };
  if ("results" in bruto && Array.isArray(bruto.results)) {
    if (bruto.results.length === 0) return { tipo: "ausente" };
    if (bruto.results.length > 1) return { tipo: "ambiguo" };
    return interpretarJob(pedidoId, bruto.results[0]);
  }
  const id = extrairJobId(bruto);
  if (!id || id !== pedidoId) return { tipo: "ambiguo" };
  let executionId: string | null = null;
  if ("extra_vars" in bruto && bruto.extra_vars && typeof bruto.extra_vars === "object") {
    const vars = bruto.extra_vars as Record<string, unknown>;
    if (typeof vars.execution_id === "string") executionId = vars.execution_id;
  }
  return { tipo: "identificado", id, executionId };
}

function extrairJobId(bruto: unknown): string | null {
  if (!bruto || typeof bruto !== "object") return null;
  if ("id" in bruto && (typeof bruto.id === "string" || typeof bruto.id === "number")) {
    return String(bruto.id);
  }
  if ("job" in bruto && (typeof bruto.job === "string" || typeof bruto.job === "number")) {
    return String(bruto.job);
  }
  return null;
}

/** Cliente padrão baseado em env. Injetável nos testes via parâmetro. */
export const clienteAwx: AwxClient = criarClienteAwx();
