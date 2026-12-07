import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { LAB_CLASSES, type LabClass } from "./types.js";
import {
  classificarBindingsLab,
  carregarBindingsLabAtivos,
} from "./sc134-write-session.js";

/**
 * Incremento 6 (T1031) · Vínculo device NetOps → inventário AWX de
 * laboratório (D-6-01, D-6-03, FR-112, FR-117).
 *
 * Piloto fechado: só as classes de `LAB_CLASSES`. `inventory_name` é o
 * nome lógico no inventário estático versionado como código — nunca IP,
 * CIDR ou hostname literal (ADR-0036). Incremento 0045 (ADR-0037) acrescenta
 * `lab_routeros_vlan` — bancada lab RouterOS (RB5009), sem endereço/host no
 * git (endereço só em `extra_vars` pós pré-check).
 */

export type LabBinding = {
  id: string;
  device_id: string;
  lab_class: LabClass;
  inventory_name: string;
  active: boolean;
  created_by: string;
  created_at: Date;
  updated_at: Date;
};

type Row = LabBinding;

function isLabClass(value: string): value is LabClass {
  return (LAB_CLASSES as readonly string[]).includes(value);
}

export async function listBindings(
  tx: postgres.TransactionSql,
): Promise<{ items: LabBinding[] }> {
  const items = await tx<Row[]>`
    select id, device_id, lab_class, inventory_name, active, created_by,
           created_at, updated_at
      from automation_inventory_binding
     order by created_at desc
     limit 200`;
  return { items };
}

export async function upsertBinding(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: {
    device_id: string;
    lab_class: string;
    inventory_name: string;
    active?: boolean;
  },
  correlationId: string,
): Promise<LabBinding> {
  if (!isLabClass(input.lab_class)) {
    throw new DomainError(422, "fora_do_piloto");
  }
  const inventoryName = input.inventory_name.trim();
  if (inventoryName.length < 1) {
    throw new DomainError(422, "requisicao_malformada");
  }
  const active = input.active ?? true;

  const [device] = await tx<{ id: string }[]>`
    select id
      from device
     where id = ${input.device_id}::uuid
       and archived_at is null
     limit 1`;
  if (!device) throw new DomainError(404, "dispositivo_nao_encontrado");

  const [row] = await tx<Row[]>`
    insert into automation_inventory_binding
      (org_id, environment_id, device_id, lab_class, inventory_name, active, created_by)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${input.device_id},
       ${input.lab_class}, ${inventoryName}, ${active}, ${actorId})
    on conflict (org_id, environment_id, device_id, lab_class) do update
      set inventory_name = excluded.inventory_name,
          active = excluded.active,
          updated_at = now()
    returning id, device_id, lab_class, inventory_name, active, created_by,
              created_at, updated_at`;
  if (!row) throw new Error("binding não persistido");

  await recordAudit(tx, escopo, {
    action: "automation.inventory.binding_updated",
    outcome: "sucesso",
    actorId,
    targetType: "automation_inventory_binding",
    targetId: row.id,
    params: {
      device_id: row.device_id,
      lab_class: row.lab_class,
      inventory_name: row.inventory_name,
      active: row.active,
    },
    correlationId,
  });

  return row;
}

/**
 * Guarda de pré-check (FR-117): ausência de binding ativo é
 * `alvo_nao_laboratorio`, mesmo com allowlist de destino válida.
 */
export async function assertDeviceIsLab(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<
  | { ok: true; lab_class: LabClass }
  | { ok: false; codigo: "alvo_nao_laboratorio" | "binding_lab_ambiguo" }
> {
  const classe = classificarBindingsLab(await carregarBindingsLabAtivos(tx, deviceId));
  if (classe.status === "ambiguo") {
    return { ok: false, codigo: "binding_lab_ambiguo" };
  }
  if (classe.status !== "unico") {
    return { ok: false, codigo: "alvo_nao_laboratorio" };
  }
  const labClass = classe.binding.lab_class;
  if (!(LAB_CLASSES as readonly string[]).includes(labClass)) {
    return { ok: false, codigo: "alvo_nao_laboratorio" };
  }
  return { ok: true, lab_class: labClass as LabClass };
}
