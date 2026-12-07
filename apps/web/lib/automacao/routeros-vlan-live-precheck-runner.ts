import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { resolverSegredoParaValidacao } from "@/lib/devices/secret-bridge.js";
import type { Ator } from "@/lib/devices/types.js";
import {
  CanalDoWorkerError,
  clienteVlanLivePrecheckMtls,
} from "@/lib/devices/worker-client.js";
import { ClaimError, emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";
import type { Scope } from "@/lib/scope/context.js";
import type {
  LivePrecheckResult,
  LivePrecheckRunner,
} from "./routeros-vlan-live-precheck.js";

const FALHA_ACESSO: LivePrecheckResult = {
  ok: false,
  codigo: "routeros_acesso_admin_falhou",
};

export type DepsLivePrecheckRunner = {
  tx: postgres.TransactionSql;
  escopo: Scope;
  ator: Ator;
  correlationId: string;
};

async function lerTimeoutMs(tx: postgres.TransactionSql, envId: string): Promise<number> {
  const [linha] = await tx<{ ms: number }[]>`
    select connector_timeout_ms as ms from environment where id = ${envId}`;
  return linha?.ms ?? 5000;
}

/**
 * T1280 · Factory do runner live (secret-bridge + claim `device.validate` + worker mTLS).
 * Valor de credencial só em memória; nunca log.
 */
export function criarLivePrecheckRunner(deps: DepsLivePrecheckRunner): LivePrecheckRunner {
  const { tx, escopo, ator, correlationId } = deps;

  return async (entrada): Promise<LivePrecheckResult> => {
    const audiencia = process.env.CLAIM_AUDIENCE ?? "";
    if (!audiencia) return FALHA_ACESSO;

    const desfecho = await resolverSegredoParaValidacao(
      tx,
      escopo,
      ator,
      correlationId,
      entrada.deviceId,
    );
    if (!desfecho.ok) return FALHA_ACESSO;

    const alvo = desfecho.alvo;
    if (alvo.authMethod !== "https_basic") return FALHA_ACESSO;

    const username = alvo.segredo.fields.username;
    const password = alvo.segredo.fields.password;
    if (!username || !password) return FALHA_ACESSO;

    const timeoutMs = await lerTimeoutMs(tx, escopo.environmentId);
    const jti = randomUUID();

    let claim: string;
    try {
      claim = await emitirClaim(
        transitFromEnv(),
        {
          ok: true,
          id: "netops-web",
          name: process.env.APP_SERVICE_NAME ?? "netops-web",
          authorizedActions: ["device.validate"],
        },
        {
          audiencia,
          correlationId,
          escopo: { orgId: escopo.orgId, environmentId: escopo.environmentId },
          deviceId: alvo.deviceId,
          credentialVersion: alvo.credentialVersion,
          jti,
        },
      );
    } catch (e) {
      if (e instanceof ClaimError) return FALHA_ACESSO;
      throw e;
    }

    try {
      return await clienteVlanLivePrecheckMtls({
        claim,
        deviceId: alvo.deviceId,
        address: alvo.managementAddress,
        port: alvo.managementPort,
        authMethod: "https_basic",
        secret: { username, password },
        knownHostFingerprint: alvo.knownHostFingerprint,
        phase: entrada.phase,
        params: entrada.params,
        timeoutMs,
      });
    } catch (e) {
      if (e instanceof CanalDoWorkerError) return FALHA_ACESSO;
      throw e;
    }
  };
}
