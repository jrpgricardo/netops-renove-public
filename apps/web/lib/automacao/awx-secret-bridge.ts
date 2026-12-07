import type postgres from "postgres";
import { recordAudit } from "../audit/writer.js";
import { decide } from "../rbac/engine.js";
import type { Principal } from "../rbac/engine.js";
import type { Scope } from "../scope/context.js";
import { METHODS, type AuthMethod } from "../vault/methods.js";

/**
 * T931 · **Exceção nomeada da família ADR-0016** — secret-bridge de launch AWX
 * (D-5-B-10 A, ADR-0029/0030/0032).
 *
 * Não importa `connectors/secret-bridge` nem `devices/secret-bridge`: cada
 * exceção é um caminho fechado com chamador único. Valor só em memória; nunca
 * log, resposta, trilha, fila ou `extra_vars` persistidos.
 *
 * Guardas (nesta ordem, todos antes de `lerDoCofre`):
 * 1. RBAC `automation.plan.execute`
 * 2–3. Tenant/ambiente via RLS
 * 4. Credencial existe, ativa, no ambiente
 * 5. Método de autenticação conhecido
 * 6. Auditoria na mesma transação (`automation.secret_access`)
 */

export type AtorLaunch = { userId: string; principal: Principal };

export type MotivoNegadoLaunch =
  | "sem_permissao"
  | "credencial_inexistente"
  | "credencial_revogada"
  | "credencial_de_outro_ambiente"
  | "cofre_indisponivel"
  | "segredo_inexistente";

export type SegredoLaunch = {
  credentialId: string;
  authMethod: AuthMethod;
  /** Campos do cofre (password/token ou username+password). */
  fields: Readonly<Record<string, string>>;
};

export type DesfechoLaunchBridge =
  | { ok: true; segredo: SegredoLaunch }
  | { ok: false; motivo: MotivoNegadoLaunch };

class FalhaDeCofre extends Error {
  constructor(readonly motivo: MotivoNegadoLaunch) {
    super(motivo);
    this.name = "FalhaDeCofre";
  }
}

type LinhaCredencial = {
  id: string;
  status: string;
  environment_id: string;
  vault_path: string | null;
  vault_version: number | null;
  auth_method: string | null;
};

async function lerCamposDoCofre(
  path: string,
  version: number,
  campos: readonly string[],
  env: Partial<Record<string, string>> = process.env,
): Promise<Record<string, string>> {
  const addr = env.BAO_ADDR;
  const token = env.BAO_TOKEN;
  const mount = env.BAO_MOUNT ?? "secret";
  if (!addr || !token) throw new FalhaDeCofre("cofre_indisponivel");

  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), 5_000);
  let resposta: Response;
  try {
    resposta = await fetch(`${addr}/v1/${mount}/data/${path}?version=${version}`, {
      headers: { "X-Vault-Token": token },
      signal: controle.signal,
    });
  } catch {
    throw new FalhaDeCofre("cofre_indisponivel");
  } finally {
    clearTimeout(relogio);
  }

  if (resposta.status === 404) throw new FalhaDeCofre("segredo_inexistente");
  if (!resposta.ok) throw new FalhaDeCofre("cofre_indisponivel");

  const corpo = (await resposta.json()) as { data?: { data?: Record<string, unknown> } };
  const data = corpo.data?.data ?? {};
  const out: Record<string, string> = {};
  for (const campo of campos) {
    const valor = data[campo];
    if (typeof valor !== "string" || valor.length === 0) {
      throw new FalhaDeCofre("segredo_inexistente");
    }
    out[campo] = valor;
  }
  return out;
}

async function registrarNegativa(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  correlationId: string,
  credentialId: string,
  motivo: MotivoNegadoLaunch,
): Promise<void> {
  await recordAudit(tx, escopo, {
    action: "automation.execution.denied",
    outcome: "negado",
    actorId: ator.userId,
    targetType: "credential",
    targetId: credentialId,
    params: {
      reason: motivo,
      correlation_id: correlationId,
    },
    correlationId,
  });
}

/**
 * Resolve o segredo de equipamento para **um** launch AWX.
 * O chamador único é `awx-launch.ts` (teste de chamador único vigia).
 */
export async function resolverSegredoParaLaunch(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  correlationId: string,
  credentialId: string,
  env: Partial<Record<string, string>> = process.env,
): Promise<DesfechoLaunchBridge> {
  const decisao = decide(ator.principal, "automation.plan.execute");
  if (!decisao.allowed) {
    await registrarNegativa(tx, escopo, ator, correlationId, credentialId, "sem_permissao");
    return { ok: false, motivo: "sem_permissao" };
  }

  const [linha] = await tx<LinhaCredencial[]>`
    select id, status, environment_id::text as environment_id,
           vault_path, vault_version, auth_method
      from credential
     where id = ${credentialId}`;

  if (!linha || !linha.vault_path || linha.vault_version === null || !linha.auth_method) {
    await registrarNegativa(tx, escopo, ator, correlationId, credentialId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  if (linha.status !== "ativa") {
    await registrarNegativa(tx, escopo, ator, correlationId, credentialId, "credencial_revogada");
    return { ok: false, motivo: "credencial_revogada" };
  }
  if (linha.environment_id !== escopo.environmentId) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, credentialId, "credencial_de_outro_ambiente",
    );
    return { ok: false, motivo: "credencial_de_outro_ambiente" };
  }

  const authMethod = linha.auth_method as AuthMethod;
  if (!METHODS[authMethod]) {
    await registrarNegativa(tx, escopo, ator, correlationId, credentialId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  const campos =
    authMethod === "https_basic"
      ? (["username", "password"] as const)
      : ([METHODS[authMethod].secretField] as const);

  let fields: Record<string, string>;
  try {
    fields = await lerCamposDoCofre(linha.vault_path, linha.vault_version, campos, env);
  } catch (erro) {
    const motivo = erro instanceof FalhaDeCofre ? erro.motivo : "cofre_indisponivel";
    await registrarNegativa(tx, escopo, ator, correlationId, credentialId, motivo);
    return { ok: false, motivo };
  }

  await recordAudit(tx, escopo, {
    action: "automation.secret_access",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "credential",
    targetId: credentialId,
    params: {
      credential_id: credentialId,
      purpose: "awx_launch",
      correlation_id: correlationId,
    },
    correlationId,
  });

  return {
    ok: true,
    segredo: { credentialId, authMethod, fields },
  };
}
