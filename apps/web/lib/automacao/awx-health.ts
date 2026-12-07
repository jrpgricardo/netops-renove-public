import type postgres from "postgres";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import type { AwxInstanceStatus } from "./types.js";

/**
 * Incremento 6 (T1021) · Registro de saúde do AWX dedicado ao laboratório
 * (D-6-01, D-6-02, D-6-12, FR-110).
 *
 * `automation_awx_instance` guarda só metadado operacional — nunca token,
 * senha, private key ou URL com credencial embutida (SR-114). `AWX_BASE_URL`
 * e `AWX_TOKEN` continuam runtime (env/OpenBao) e NUNCA são persistidos,
 * logados ou devolvidos por esta rota.
 */

const DEFAULT_LABEL = "awx-lab";
const DEFAULT_VERSION_PIN = "netops/awx-lab-api:0.1.0";
const PING_TIMEOUT_MS = 5_000;

export type AwxHealth = {
  status: AwxInstanceStatus;
  version_pin: string | null;
  label: string;
  last_health_at: Date | null;
};

type Row = AwxHealth;

/**
 * Lê `automation_awx_instance` (no máximo uma linha por par org+ambiente).
 * Ausência de linha NÃO é indisponibilidade — é instância ainda não
 * declarada: devolve o padrão `declarada`/`awx-lab` SEM inserir nada. O
 * primeiro insert é sempre um ato explícito (`upsertAwxInstance` ou a
 * primeira sonda), nunca um efeito colateral de leitura.
 */
export async function getAwxHealth(tx: postgres.TransactionSql): Promise<AwxHealth> {
  const [row] = await tx<Row[]>`
    select status, version_pin, label, last_health_at
      from automation_awx_instance
     limit 1`;

  if (!row) {
    return {
      status: "declarada",
      version_pin: DEFAULT_VERSION_PIN,
      label: DEFAULT_LABEL,
      last_health_at: null,
    };
  }
  return row;
}

/** Upsert declarativo de metadado (label/version_pin/callback_audience). */
export async function upsertAwxInstance(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: { label?: string; version_pin?: string; callback_audience?: string | null },
  correlationId: string,
): Promise<AwxHealth> {
  const label = input.label?.trim() || DEFAULT_LABEL;
  const versionPin = input.version_pin?.trim() || null;
  const callbackAudience = input.callback_audience ?? null;

  const [row] = await tx<Row[]>`
    insert into automation_awx_instance
      (org_id, environment_id, label, version_pin, callback_audience, updated_by)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${label}, ${versionPin},
       ${callbackAudience}, ${actorId})
    on conflict (org_id, environment_id) do update
      set label = excluded.label,
          version_pin = excluded.version_pin,
          callback_audience = excluded.callback_audience,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning status, version_pin, label, last_health_at`;
  if (!row) throw new Error("instância AWX não persistida");

  await recordAudit(tx, escopo, {
    action: "automation.awx.health",
    outcome: "sucesso",
    actorId,
    targetType: "automation_awx_instance",
    targetId: escopo.environmentId,
    params: { status: row.status, version_pin: row.version_pin, label: row.label },
    correlationId,
  });

  return row;
}

/** Sonda mínima injetável nos testes. Produção usa `fetch`. */
export type AwxPingClient = { ping(): Promise<boolean> };

async function pingViaFetch(baseUrl: string, token: string): Promise<boolean> {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), PING_TIMEOUT_MS);
  try {
    // NUNCA logar esta URL nem o cabeçalho Authorization — token de serviço.
    const resposta = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v2/ping/`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controle.signal,
    });
    return resposta.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(relogio);
  }
}

async function upsertStatus(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  status: AwxInstanceStatus,
  label: string,
  versionPin: string | null,
): Promise<AwxHealth> {
  const [row] = await tx<Row[]>`
    insert into automation_awx_instance
      (org_id, environment_id, label, version_pin, status, last_health_at, updated_by)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${label}, ${versionPin},
       ${status}, now(), ${actorId})
    on conflict (org_id, environment_id) do update
      set status = excluded.status,
          last_health_at = excluded.last_health_at,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning status, version_pin, label, last_health_at`;
  if (!row) throw new Error("saúde AWX não persistida");
  return row;
}

/**
 * Sonda de saúde (FR-110). Sem `AWX_BASE_URL`/`AWX_TOKEN` → `indisponivel`
 * direto, sem tentativa de rede (fail-closed, D-6-02). Nunca lança: falha de
 * ping é resultado de negócio (`indisponivel`), não excepcional.
 */
export async function probeAwxHealth(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  correlationId: string,
  awx?: AwxPingClient,
): Promise<AwxHealth> {
  const baseUrl = process.env.AWX_BASE_URL;
  const token = process.env.AWX_TOKEN;

  const atual = await getAwxHealth(tx);
  const label = atual.label;
  const versionPin = atual.version_pin;

  if (!baseUrl || !token) {
    const health = await upsertStatus(tx, escopo, actorId, "indisponivel", label, versionPin);
    await recordAudit(tx, escopo, {
      action: "automation.awx.health",
      outcome: "falha",
      actorId,
      targetType: "automation_awx_instance",
      targetId: escopo.environmentId,
      params: { status: health.status, version_pin: health.version_pin, label: health.label },
      correlationId,
    });
    return health;
  }

  let saudavel: boolean;
  try {
    saudavel = awx ? await awx.ping() : await pingViaFetch(baseUrl, token);
  } catch {
    saudavel = false;
  }

  const status: AwxInstanceStatus = saudavel ? "saudavel" : "indisponivel";
  const health = await upsertStatus(tx, escopo, actorId, status, label, versionPin);

  await recordAudit(tx, escopo, {
    action: "automation.awx.health",
    outcome: saudavel ? "sucesso" : "falha",
    actorId,
    targetType: "automation_awx_instance",
    targetId: escopo.environmentId,
    params: { status: health.status, version_pin: health.version_pin, label: health.label },
    correlationId,
  });

  return health;
}
