import type postgres from "postgres";
import { z } from "zod";
import { recordAudit } from "@/lib/audit/writer.js";
import { avaliarNoEscopo } from "@/lib/destinations/manage.js";
import type { Scope } from "@/lib/scope/context.js";

/**
 * T420 · Registro de dispositivos (FR-001–FR-007, ADR-0020 camada 2).
 */

export type Dispositivo = {
  id: string;
  name: string;
  managementAddress: string;
  managementPort: number;
  vendorId: string;
  platformId: string;
  site: string;
  operationalUnitId: string | null;
  tags: string[];
  origin: "manual" | "nautobot_import";
  inventoryState: "pending_reconciliation" | "reconciled" | "conflict";
  serialNumber: string | null;
  nautobotExternalId: string | null;
  validationState: string;
  credentialId: string | null;
  credentialVersionAtValidation: number | null;
  lastValidatedAt: Date | null;
  archivedAt: Date | null;
  pendingHostFingerprint: string | null;
  pendingHostFingerprintKind: "ssh" | "tls" | null;
  knownHostFingerprint: string | null;
  hostIdentityConfirmedAt: Date | null;
};

export class DispositivoInvalidoError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "DispositivoInvalidoError";
  }
}

export class DestinoNaoAutorizadoError extends Error {
  constructor(readonly host: string) {
    super("destino_nao_autorizado");
    this.name = "DestinoNaoAutorizadoError";
  }
}

export class EnderecoDuplicadoError extends Error {
  constructor(readonly existingId: string) {
    super("endereco_duplicado");
    this.name = "EnderecoDuplicadoError";
  }
}

const ENDERECO_EMBUTIDO = /@|:\/\/|^https?:/i;

export function validarEnderecoGerenciamento(endereco: string): void {
  if (!endereco.trim()) throw new DispositivoInvalidoError("endereco_vazio");
  if (ENDERECO_EMBUTIDO.test(endereco)) throw new DispositivoInvalidoError("credencial_embutida");
}

export const entradaDispositivo = z.object({
  name: z.string().min(1).max(256),
  managementAddress: z.string().min(1).max(253),
  managementPort: z.number().int().min(1).max(65535).optional(),
  vendorId: z.string().min(1),
  platformId: z.string().min(1),
  site: z.string().max(256).optional(),
  operationalUnitId: z.string().uuid().nullable().optional(),
  tags: z.array(z.string().max(64)).max(32).optional(),
  credentialId: z.string().uuid().nullable().optional(),
});
export type EntradaDispositivo = z.infer<typeof entradaDispositivo>;

function mapear(l: Record<string, unknown>): Dispositivo {
  return {
    id: String(l.id),
    name: String(l.name),
    managementAddress: String(l.management_address),
    managementPort: Number(l.management_port),
    vendorId: String(l.vendor_id),
    platformId: String(l.platform_id),
    site: typeof l.site === "string" ? l.site : "",
    operationalUnitId: (l.operational_unit_id as string | null) ?? null,
    tags: (l.tags as string[]) ?? [],
    origin: l.origin as Dispositivo["origin"],
    inventoryState: l.inventory_state as Dispositivo["inventoryState"],
    serialNumber: (l.serial_number as string | null) ?? null,
    nautobotExternalId: (l.nautobot_external_id as string | null) ?? null,
    validationState: String(l.validation_state),
    credentialId: (l.credential_id as string | null) ?? null,
    credentialVersionAtValidation:
      l.credential_version_at_validation === null
        ? null
        : Number(l.credential_version_at_validation),
    lastValidatedAt: (l.last_validated_at as Date | null) ?? null,
    archivedAt: (l.archived_at as Date | null) ?? null,
    pendingHostFingerprint: (l.pending_host_fingerprint as string | null) ?? null,
    pendingHostFingerprintKind: (l.pending_host_fingerprint_kind as "ssh" | "tls" | null) ?? null,
    knownHostFingerprint: (l.known_host_fingerprint as string | null) ?? null,
    hostIdentityConfirmedAt: (l.host_identity_confirmed_at as Date | null) ?? null,
  };
}

async function assertAllowlist(
  tx: postgres.TransactionSql,
  host: string,
): Promise<void> {
  const r = await avaliarNoEscopo(tx, host);
  if (r.covered !== true) {
    throw new DestinoNaoAutorizadoError(host);
  }
}

async function assertPlataforma(
  tx: postgres.TransactionSql,
  vendorId: string,
  platformId: string,
): Promise<void> {
  const [p] = await tx<{ id: string }[]>`
    select id from platform where id = ${platformId} and vendor_id = ${vendorId}`;
  if (!p) throw new DispositivoInvalidoError("plataforma_invalida");
}

export async function registrarDispositivo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: EntradaDispositivo,
): Promise<Dispositivo> {
  validarEnderecoGerenciamento(entrada.managementAddress);
  await assertPlataforma(tx, entrada.vendorId, entrada.platformId);
  await assertAllowlist(tx, entrada.managementAddress);

  const [dup] = await tx<{ id: string }[]>`
    select id from device
     where environment_id = ${escopo.environmentId}
       and management_address = ${entrada.managementAddress}
       and management_port = ${entrada.managementPort ?? 22}
       and archived_at is null`;
  if (dup) throw new EnderecoDuplicadoError(dup.id);

  const validationState = entrada.credentialId ? "not_validated" : "not_validated";

  const [linha] = await tx<Record<string, unknown>[]>`
    insert into device (
      org_id, environment_id, name, management_address, management_port,
      vendor_id, platform_id, site, operational_unit_id, tags,
      credential_id, validation_state
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${entrada.name},
      ${entrada.managementAddress}, ${entrada.managementPort ?? 22},
      ${entrada.vendorId}, ${entrada.platformId}, ${entrada.site ?? ""},
      ${entrada.operationalUnitId ?? null}, ${entrada.tags ?? []},
      ${entrada.credentialId ?? null}, ${validationState}
    ) returning *`;

  const device = mapear(linha!);
  await recordAudit(tx, escopo, {
    action: "device.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: device.id,
    params: {
      device_id: device.id,
      host: device.managementAddress,
      vendor_id: device.vendorId,
      platform_id: device.platformId,
      credential_id: device.credentialId,
    },
    correlationId,
  });
  return device;
}

export async function atualizarDispositivo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  entrada: Partial<EntradaDispositivo>,
): Promise<Dispositivo | null> {
  if (entrada.managementAddress !== undefined) {
    validarEnderecoGerenciamento(entrada.managementAddress);
    await assertAllowlist(tx, entrada.managementAddress);
  }
  if (entrada.vendorId && entrada.platformId) {
    await assertPlataforma(tx, entrada.vendorId, entrada.platformId);
  }

  const [atual] = await tx<{ credential_id: string | null }[]>`
    select credential_id from device where id = ${id} and archived_at is null`;
  if (!atual) return null;

  const credencialMuda =
    entrada.credentialId !== undefined && entrada.credentialId !== atual.credential_id;

  const [linha] = await tx<Record<string, unknown>[]>`
    update device set
      name = coalesce(${entrada.name ?? null}, name),
      management_address = coalesce(${entrada.managementAddress ?? null}, management_address),
      management_port = coalesce(${entrada.managementPort ?? null}::integer, management_port),
      vendor_id = coalesce(${entrada.vendorId ?? null}, vendor_id),
      platform_id = coalesce(${entrada.platformId ?? null}, platform_id),
      site = coalesce(${entrada.site ?? null}, site),
      operational_unit_id = coalesce(${entrada.operationalUnitId ?? null}::uuid, operational_unit_id),
      tags = coalesce(${entrada.tags ?? null}::text[], tags),
      credential_id = case
        when ${entrada.credentialId !== undefined} then ${entrada.credentialId ?? null}::uuid
        else credential_id
      end,
      validation_state = case
        when ${credencialMuda} then 'validation_required'
        else validation_state
      end,
      credential_version_at_validation = case
        when ${credencialMuda} then null
        else credential_version_at_validation
      end,
      updated_at = now()
    where id = ${id} and archived_at is null
    returning *`;

  if (!linha) return null;
  const device = mapear(linha);
  await recordAudit(tx, escopo, {
    action: "device.update",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: device.id,
    params: { device_id: device.id, host: device.managementAddress },
    correlationId,
  });
  return device;
}

export async function arquivarDispositivo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
): Promise<boolean> {
  const [linha] = await tx<{ id: string; management_address: string }[]>`
    update device set archived_at = now(), updated_at = now()
    where id = ${id} and archived_at is null
    returning id, management_address`;
  if (!linha) return false;
  await recordAudit(tx, escopo, {
    action: "device.archive",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: linha.id,
    params: { device_id: linha.id, host: linha.management_address },
    correlationId,
  });
  return true;
}

export async function listarDispositivos(
  tx: postgres.TransactionSql,
  incluirArquivados = false,
): Promise<Dispositivo[]> {
  const linhas = await tx<Record<string, unknown>[]>`
    select * from device
     where ${incluirArquivados ? tx`true` : tx`archived_at is null`}
     order by name`;
  return linhas.map(mapear);
}

export async function buscarDispositivo(
  tx: postgres.TransactionSql,
  id: string,
): Promise<Dispositivo | null> {
  const [linha] = await tx<Record<string, unknown>[]>`
    select * from device where id = ${id}`;
  return linha ? mapear(linha) : null;
}

/** FR-009 · Dispositivos que compartilham credencial — impacto de rotação. */
export async function dispositivosPorCredencial(
  tx: postgres.TransactionSql,
  credentialId: string,
): Promise<{ id: string; name: string; managementAddress: string }[]> {
  const linhas = await tx<{ id: string; name: string; management_address: string }[]>`
    select id, name, management_address from device
     where credential_id = ${credentialId} and archived_at is null
     order by name`;
  return linhas.map((l) => ({
    id: l.id,
    name: l.name,
    managementAddress: l.management_address,
  }));
}

export async function invalidarVereditoPorCredencial(
  tx: postgres.TransactionSql,
  credentialId: string,
): Promise<number> {
  const linhas = await tx<{ id: string }[]>`
    update device set
      validation_state = 'validation_required',
      credential_version_at_validation = null,
      updated_at = now()
    where credential_id = ${credentialId} and archived_at is null
      and validation_state in ('validated', 'stale')
    returning id`;
  return linhas.length;
}
