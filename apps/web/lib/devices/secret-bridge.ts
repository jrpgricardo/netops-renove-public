import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import { decide } from "@/lib/rbac/engine.js";
import { avaliarNoEscopo } from "@/lib/destinations/manage.js";
import type { Scope } from "@/lib/scope/context.js";
import { METHODS, type AuthMethod } from "@/lib/vault/methods.js";
import { validarDestinoDeInstalacao } from "./installation-allowlist.js";
import type { AlvoDispositivo, Ator, DesfechoDaPonte, MotivoNegado } from "./types.js";

/**
 * T428 · **A SEGUNDA EXCEÇÃO** — resolução de segredo para validação de dispositivo
 * (ADR-0019). Os sete guardas, nesta ordem, todos antes de resolver.
 */

class FalhaDeCofre extends Error {
  constructor(readonly motivo: MotivoNegado) {
    super(motivo);
    this.name = "FalhaDeCofre";
  }
}

type LinhaDoDispositivo = {
  id: string;
  management_address: string;
  management_port: number;
  vendor_id: string;
  platform_id: string;
  archived_at: Date | null;
  known_host_fingerprint: string | null;
  credential_id: string | null;
  cred_status: string | null;
  cred_env: string | null;
  vault_path: string | null;
  vault_version: number | null;
  auth_method: string | null;
  timeout_ms: number;
};

/**
 * ADR-0019. O token da aplicação (`BAO_TOKEN`, política `netops-app`) não lê
 * valor. A ponte usa um token à parte (`BAO_DEVICE_BRIDGE_TOKEN`) quando a
 * instalação o define. Sem ele, cai no token da aplicação e o cofre recusa.
 */
export function tokenDaPonteDispositivo(
  env: Partial<Record<string, string>> = process.env,
): string | undefined {
  const dedicado = env.BAO_DEVICE_BRIDGE_TOKEN?.trim();
  if (dedicado) return dedicado;
  return env.BAO_TOKEN;
}

async function lerCamposDoCofre(
  path: string,
  version: number,
  campos: readonly string[],
  opcionais: readonly string[],
  env: Partial<Record<string, string>> = process.env,
): Promise<Record<string, string>> {
  const addr = env.BAO_ADDR;
  const token = tokenDaPonteDispositivo(env);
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
  for (const campo of opcionais) {
    const valor = data[campo];
    if (typeof valor === "string" && valor.length > 0) out[campo] = valor;
  }
  return out;
}

export async function resolverSegredoParaValidacao(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  credentialVersion?: number,
): Promise<DesfechoDaPonte> {
  const decisao = decide(ator.principal, "device.validate");
  if (!decisao.allowed) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "sem_permissao");
    return { ok: false, motivo: "sem_permissao" };
  }

  const [linha] = await tx<LinhaDoDispositivo[]>`
    select d.id, d.management_address, d.management_port, d.vendor_id, d.platform_id,
           d.archived_at, d.known_host_fingerprint, d.credential_id,
           coalesce(e.connector_timeout_ms, 5000) as timeout_ms,
           k.status as cred_status, k.environment_id::text as cred_env,
           k.vault_path, k.vault_version, k.auth_method
      from device d
      join environment e on e.id = d.environment_id
      left join credential k on k.id = d.credential_id
     where d.id = ${deviceId}`;

  if (!linha) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "dispositivo_inexistente");
    return { ok: false, motivo: "dispositivo_inexistente" };
  }
  if (linha.archived_at) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "dispositivo_arquivado");
    return { ok: false, motivo: "dispositivo_arquivado" };
  }
  if (!linha.credential_id || !linha.cred_status || !linha.vault_path || linha.vault_version === null) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  if (linha.cred_status !== "ativa") {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "credencial_revogada");
    return { ok: false, motivo: "credencial_revogada" };
  }
  if (linha.cred_env !== escopo.environmentId) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, deviceId, "credencial_de_outro_ambiente",
    );
    return { ok: false, motivo: "credencial_de_outro_ambiente" };
  }

  const versaoPedida = credentialVersion ?? linha.vault_version;
  if (versaoPedida !== linha.vault_version) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, deviceId, "versao_credencial_indisponivel",
    );
    return { ok: false, motivo: "versao_credencial_indisponivel" };
  }

  const allowlistTenant = await avaliarNoEscopo(tx, linha.management_address);
  if (allowlistTenant.covered !== true) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "destino_nao_autorizado");
    return { ok: false, motivo: "destino_nao_autorizado" };
  }

  const allowlistInst = validarDestinoDeInstalacao(linha.management_address);
  if (!allowlistInst.ok) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "instalacao_nao_autorizada");
    return { ok: false, motivo: "instalacao_nao_autorizada" };
  }

  const authMethod = linha.auth_method as AuthMethod;
  if (!METHODS[authMethod]) {
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  const campos =
    authMethod === "https_basic"
      ? (["username", "password"] as const)
      : ([METHODS[authMethod].secretField] as const);
  const opcionais = authMethod === "ssh_password" ? (["username"] as const) : ([] as const);

  let fields: Record<string, string>;
  try {
    fields = await lerCamposDoCofre(linha.vault_path, versaoPedida, campos, opcionais);
  } catch (erro) {
    const motivo = erro instanceof FalhaDeCofre ? erro.motivo : "cofre_indisponivel";
    await registrarNegativa(tx, escopo, ator, correlationId, deviceId, motivo);
    return { ok: false, motivo };
  }

  await recordAudit(tx, escopo, {
    action: "device.secret_access",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      credential_id: linha.credential_id,
      purpose: "device_validate",
    },
    correlationId,
  });

  const ips = allowlistTenant.resolvedAddresses.length > 0
    ? allowlistTenant.resolvedAddresses
    : [linha.management_address];

  const alvo: AlvoDispositivo = {
    deviceId: linha.id,
    platformId: linha.platform_id,
    vendorId: linha.vendor_id,
    managementAddress: linha.management_address,
    managementPort: linha.management_port,
    credentialId: linha.credential_id,
    credentialVersion: versaoPedida,
    authMethod,
    segredo: { authMethod, fields },
    fixedAddresses: ips,
    knownHostFingerprint: linha.known_host_fingerprint,
  };
  return { ok: true, alvo };
}

async function registrarNegativa(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  motivo: MotivoNegado,
): Promise<void> {
  await recordAudit(tx, escopo, {
    action: "device.secret_access",
    outcome: "negado",
    actorId: ator.userId,
    targetType: "device",
    targetId: deviceId,
    params: { device_id: deviceId, purpose: `negado:${motivo}` },
    correlationId,
  });
}
