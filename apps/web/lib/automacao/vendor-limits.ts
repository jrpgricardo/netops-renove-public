import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { PILOT_VENDOR_CLASSES } from "./types.js";

export type VendorWriteLimit = {
  vendor: string;
  command_class: string;
  allowed: boolean;
};

function isPilotPair(vendor: string, commandClass: string): boolean {
  return PILOT_VENDOR_CLASSES.some(
    (p) => p.vendor === vendor && p.command_class === commandClass,
  );
}

export function validateVendorLimitItems(items: VendorWriteLimit[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!isPilotPair(item.vendor, item.command_class)) {
      throw new DomainError(422, "policy_conflict");
    }
    const key = `${item.vendor}\0${item.command_class}`;
    if (seen.has(key)) {
      throw new DomainError(422, "requisicao_malformada");
    }
    seen.add(key);
  }
}

export async function listVendorLimits(
  tx: postgres.TransactionSql,
): Promise<{ items: VendorWriteLimit[] }> {
  const rows = await tx<VendorWriteLimit[]>`
    select vendor, command_class, allowed
      from automation_vendor_write_limit
     order by vendor, command_class`;
  return { items: rows };
}

export async function setVendorLimits(
  tx: postgres.TransactionSql,
  scope: Scope,
  actorId: string,
  items: VendorWriteLimit[],
  correlationId: string,
): Promise<{ items: VendorWriteLimit[] }> {
  validateVendorLimitItems(items);

  await tx`
    delete from automation_vendor_write_limit
     where org_id = ${scope.orgId}
       and environment_id = ${scope.environmentId}`;

  for (const item of items) {
    await tx`
      insert into automation_vendor_write_limit
        (org_id, environment_id, vendor, command_class, allowed, updated_by)
      values
        (${scope.orgId}, ${scope.environmentId},
         ${item.vendor}, ${item.command_class}, ${item.allowed}, ${actorId})`;

    await recordAudit(tx, scope, {
      action: "automation.vendor_limit.updated",
      outcome: "sucesso",
      actorId,
      targetType: "automation_vendor_write_limit",
      targetId: `${item.vendor}:${item.command_class}`,
      params: {
        vendor: item.vendor,
        command_class: item.command_class,
        allowed: item.allowed,
        reason: "substituicao_limites",
      },
      correlationId,
    });
  }

  return listVendorLimits(tx);
}

/** Deny-by-default: linha ausente ou allowed=false → negado (ADR-0032). */
function normalizarVendor(platformId: string): string {
  if (platformId === "ios-xe" || platformId === "cisco_ios_xe") return "cisco_ios_xe";
  if (platformId === "fortios") return "fortios";
  // Incremento 0045 (ADR-0037/0038) — bancada lab RouterOS (RB5009).
  if (platformId === "mikrotik" || platformId === "mikrotik_routeros" || platformId === "routeros") {
    return "routeros";
  }
  return platformId;
}

export async function checkVendorWriteAllowed(
  tx: postgres.TransactionSql,
  _scope: Scope,
  vendor: string,
  commandClass: string,
): Promise<boolean> {
  const normVendor = normalizarVendor(vendor);
  if (!isPilotPair(normVendor, commandClass)) return false;

  const [row] = await tx<{ allowed: boolean }[]>`
    select allowed
      from automation_vendor_write_limit
     where vendor = ${normVendor}
       and command_class = ${commandClass}
     limit 1`;

  return Boolean(row?.allowed);
}
