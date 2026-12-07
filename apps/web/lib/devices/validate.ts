import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { avaliarNoEscopo } from "@/lib/destinations/manage.js";
import { adquirirLockDispositivo, liberarLockDispositivo } from "@/lib/redis/device-lock.js";
import { resolverEnderecosFixos } from "./dns-fix.js";
import {
  limparRateLimitDispositivo,
  registrarTentativaDispositivo,
  verificarRateLimitDispositivo,
} from "./rate-limit.js";
import { resolverSegredoParaValidacao } from "./secret-bridge.js";
import type { Veredito } from "./verdicts.js";
import { VEREDITOS } from "./verdicts.js";
import {
  CanalDoWorkerError,
  clienteValidacaoMtls,
  type ClienteValidacaoWorker,
} from "./worker-client.js";
import type {
  Ator,
  RecusaValidacao,
  ResultadoDoWorker,
  ResultadoValidacao,
} from "./types.js";

/**
 * T437 · Orquestração da validação de dispositivo (FR-011–FR-017).
 */

export type EmissorDeClaim = (contexto: {
  escopo: Scope;
  correlationId: string;
  deviceId: string;
  credentialVersion: number;
  jti: string;
}) => Promise<string>;

function vereditoValido(v: string): v is Veredito {
  return (VEREDITOS as readonly string[]).includes(v);
}

function aplicarIdentidadeHost(
  veredito: Veredito,
  known: string | null,
  observado: string | null,
): Veredito {
  if (veredito !== "success") return veredito;
  if (!observado) return veredito;
  if (!known) return "host_identity_pending";
  if (known !== observado) return "host_identity_untrusted";
  return "success";
}

async function lerTimeoutMs(tx: postgres.TransactionSql, envId: string): Promise<number> {
  const [linha] = await tx<{ ms: number }[]>`
    select connector_timeout_ms as ms from environment where id = ${envId}`;
  return linha?.ms ?? 5000;
}

async function estadoAnterior(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<string> {
  const [d] = await tx<{ validation_state: string }[]>`
    select validation_state from device where id = ${deviceId}`;
  const st = d?.validation_state ?? "not_validated";
  return st === "validating" ? "not_validated" : st;
}

export async function validarDispositivo(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteValidacaoWorker = clienteValidacaoMtls,
): Promise<ResultadoValidacao | RecusaValidacao> {
  const rate = await verificarRateLimitDispositivo(deviceId);
  if (!rate.ok) {
    return {
      recusado: true,
      motivo: `limite_de_tentativas:${rate.retryAfterSec}`,
    };
  }

  const jti = randomUUID();

  let lockOk = false;
  try {
    lockOk = await adquirirLockDispositivo(deviceId, 120_000);
  } catch {
    return { recusado: true, motivo: "job_store_unavailable" };
  }
  if (!lockOk) {
    return { recusado: true, motivo: "validacao_em_andamento" };
  }

  try {
    const desfecho = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
      await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
      return resolverSegredoParaValidacao(tx, escopo, ator, correlationId, deviceId);
    });
    if (!desfecho.ok) return { recusado: true, motivo: desfecho.motivo };

    const alvo = desfecho.alvo;
    const timeoutMs = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
      await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
      return lerTimeoutMs(tx, escopo.environmentId);
    });

    const resolvido = await resolverEnderecosFixos(alvo.managementAddress);
    const avaliacao = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
      await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
      return avaliarNoEscopo(tx, alvo.managementAddress, {
        resolvedAddresses: resolvido.addresses,
        resolutionFailed: resolvido.failed,
      });
    });

    if (avaliacao.covered !== true) {
      await registrarTentativaDispositivo(deviceId);
      const veredito: Veredito = avaliacao.covered === "indeterminate"
        ? "unreachable"
        : "target_out_of_range";
      return sql.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
        await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
        return gravarTentativa(tx, escopo, ator, correlationId, deviceId, jti, alvo, {
          verdict: veredito,
          durationMs: 0,
          sanitizedError: "alvo fora da faixa autorizada após resolução DNS",
          observedFingerprint: null,
          observedFingerprintKind: null,
          discovery: null,
        }, resolvido.addresses);
      });
    }

    const alvoComFixacao = { ...alvo, fixedAddresses: avaliacao.resolvedAddresses };

    let worker: ResultadoDoWorker;
    try {
      const claim = await emitirClaim({
        escopo,
        correlationId,
        deviceId,
        credentialVersion: alvo.credentialVersion,
        jti,
      });
      worker = await cliente({ claim, alvo: alvoComFixacao, timeoutMs, incluirDescoberta: true });
    } catch (erro) {
      if (erro instanceof CanalDoWorkerError) {
        return { recusado: true, motivo: `canal_interno:${erro.motivo}` };
      }
      throw erro;
    }

    let veredito = vereditoValido(worker.verdict) ? worker.verdict : "unreachable";
    veredito = aplicarIdentidadeHost(
      veredito,
      alvo.knownHostFingerprint,
      worker.observedFingerprint,
    );

    if (veredito !== "success" && veredito !== "host_identity_pending") {
      await registrarTentativaDispositivo(deviceId);
    } else {
      await limparRateLimitDispositivo(deviceId);
    }

    const resultado = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
      await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
      return gravarTentativa(
        tx, escopo, ator, correlationId, deviceId, jti, alvo, {
          verdict: veredito,
          durationMs: worker.durationMs,
          sanitizedError: worker.sanitizedError,
          observedFingerprint: worker.observedFingerprint,
          observedFingerprintKind: worker.observedFingerprintKind,
          discovery: worker.discovery ?? null,
        },
        avaliacao.resolvedAddresses,
      );
    });

    return resultado;
  } finally {
    await liberarLockDispositivo(deviceId);
  }
}

type DadosWorker = {
  verdict: Veredito;
  durationMs: number;
  sanitizedError: string | null;
  observedFingerprint: string | null;
  observedFingerprintKind: "ssh" | "tls" | null;
  discovery: ResultadoDoWorker["discovery"];
};

async function gravarTentativa(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  jti: string,
  alvo: { credentialId: string; credentialVersion: number; authMethod: string },
  dados: DadosWorker,
  resolvedAddresses: string[],
): Promise<ResultadoValidacao> {
  await tx`
    update device set validation_state = 'validating', updated_at = now()
    where id = ${deviceId}`;

  const [attempt] = await tx<{ id: string }[]>`
    insert into validation_attempt (
      org_id, environment_id, device_id, initiated_by, auth_method,
      credential_version, resolved_addresses, verdict, duration_ms,
      sanitized_error, job_jti, correlation_id,
      observed_fingerprint, observed_fingerprint_kind, finished_at
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${ator.userId},
      ${alvo.authMethod}, ${alvo.credentialVersion}, ${resolvedAddresses},
      ${dados.verdict}, ${dados.durationMs}, ${dados.sanitizedError},
      ${jti}, ${correlationId},
      ${dados.observedFingerprint}, ${dados.observedFingerprintKind}, now()
    ) returning id`;

  let discoveryId: string | null = null;
  const comDescoberta =
    dados.discovery &&
    (dados.verdict === "success" || dados.verdict === "host_identity_pending");
  if (comDescoberta && dados.discovery) {
    const desc = dados.discovery;
    const [dr] = await tx<{ id: string }[]>`
      insert into discovery_result (
        org_id, environment_id, validation_attempt_id, device_id,
        reported_hostname, reported_vendor, reported_model, os_version,
        serial_number, uptime_seconds, interface_count, partial
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${attempt!.id}, ${deviceId},
        ${desc.reportedHostname}, ${desc.reportedVendor}, ${desc.reportedModel}, ${desc.osVersion},
        ${desc.serialNumber}, ${desc.uptimeSeconds}, ${desc.interfaceCount}, ${desc.partial}
      ) returning id`;
    discoveryId = dr!.id;

    if (desc.rawRedacted) {
      const [pol] = await tx<{ dias: number }[]>`
        select coalesce(
          (select retention_days from retention_policy
            where org_id = ${escopo.orgId} and scope_kind = 'discovery_raw'),
          (select retention_days from organization where id = ${escopo.orgId}),
          90
        ) as dias`;
      const dias = pol?.dias ?? 90;
      await tx`
        insert into discovery_raw (
          org_id, environment_id, discovery_result_id, content_redacted, retention_until
        ) values (
          ${escopo.orgId}, ${escopo.environmentId}, ${discoveryId}, ${desc.rawRedacted},
          now() + make_interval(days => ${dias})
        )`;
    }
  }

  let validationState = "not_validated";
  if (dados.verdict === "success") {
    validationState = "validated";
    await tx`
      update device set
        validation_state = 'validated',
        credential_version_at_validation = ${alvo.credentialVersion},
        last_validated_at = now(),
        known_host_fingerprint = coalesce(known_host_fingerprint, ${dados.observedFingerprint}),
        updated_at = now()
      where id = ${deviceId}`;
  } else if (dados.verdict === "host_identity_pending") {
    validationState = "not_validated";
    await tx`
      update device set
        validation_state = 'not_validated',
        pending_host_fingerprint = ${dados.observedFingerprint},
        pending_host_fingerprint_kind = ${dados.observedFingerprintKind},
        last_validated_at = now(),
        updated_at = now()
      where id = ${deviceId}`;
  } else {
    const anterior = await estadoAnterior(tx, deviceId);
    validationState = anterior === "validated" ? "validation_required" : anterior;
    await tx`
      update device set validation_state = ${validationState}, updated_at = now()
      where id = ${deviceId}`;
  }

  await recordAudit(tx, escopo, {
    action: "device.validate",
    outcome: dados.verdict === "success" || dados.verdict === "host_identity_pending"
      ? "sucesso"
      : "falha",
    actorId: ator.userId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      verdict: dados.verdict,
      duration_ms: String(dados.durationMs),
      sanitized_error: dados.sanitizedError,
      credential_version: String(alvo.credentialVersion),
    },
    correlationId,
  });

  return {
    deviceId,
    attemptId: attempt!.id,
    verdict: dados.verdict,
    durationMs: dados.durationMs,
    sanitizedError: dados.sanitizedError,
    validationState,
    observedFingerprint: dados.observedFingerprint,
    observedFingerprintKind: dados.observedFingerprintKind,
    discoveryId,
  };
}
