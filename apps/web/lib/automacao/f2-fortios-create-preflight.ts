/**
 * H-F2-M2 — pré-voo factual server-side antes do INSERT de sessão F2 FortiOS.
 *
 * Revalida só o que já existe em PG/código **sem** cofre, secret-bridge ou I/O `.86`.
 * Nunca emite GO_REAL_SESSION: create de sessão ≠ autorização live.
 *
 * EXTERNAL intactos (humano): RO reseed, SoD executor, janela, T1422 republicar.
 */

import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import {
  F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS,
  F2_FORTIOS_ALIAS_RO,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_GATE_ID,
  F2_FORTIOS_LAB_CLASS_HW,
  ehPlaybookHwF2FortiosHomologado,
} from "./f2-fortios-prep.js";
import {
  avaliarPreRequisitosLiveF2Fortios,
  type F2FortiosLiveBlockCode,
  type F2FortiosLivePrereqInput,
} from "./f2-fortios-live-prerequisites.js";
import { avaliarAlinhamentoHashPlaybookF2Fortios } from "./f2-fortios-session-guards.js";

export type BindingLabF2FortiosPreflight = {
  lab_class: string;
  inventory_name?: string;
};

/** Tip CONTENT_HASHES.md / T1417 — pin de código (≠ valor de segredo). */
export const F2_FORTIOS_HW_CONTENT_HASH_PINS = {
  "lab-fortios-address-object-hw":
    "759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0",
  "lab-fortios-address-object-hw-rollback":
    "82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036",
} as const satisfies Record<
  (typeof F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS)[number],
  string
>;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** EXTERNAL que o create **não** resolve (sem inventar Forti/cofre). */
export const F2_FORTIOS_CREATE_EXTERNAL_INTACT = [
  "PENDING_RO_CREDENTIAL_RESEED",
  "PENDING_SOD_EXECUTOR",
  "PENDING_WINDOW_REAPPROVAL",
  "T1422_PG_REPUBLICAR",
] as const;

export type F2FortiosCreatePreflightSnapshot = {
  gate_id: typeof F2_FORTIOS_GATE_ID;
  /** Sempre false — create não autoriza live. */
  go_real_session: false;
  verdict: "PRECHECK_PASS_FACTUAL" | "PRECHECK_FAIL";
  block_code: F2FortiosLiveBlockCode | "f2_fortios_write_ausente" | "alvo_nao_laboratorio" | "requisicao_malformada" | "f2_fortios_go_implicito_proibido" | null;
  checks: {
    device_id_uuid: boolean;
    write_alias_cataloged: boolean;
    write_distinct_from_ro: boolean;
    binding_lab_class: boolean;
    hw_homologated_code: boolean;
    hw_homologated_pg: boolean;
    playbook_hash_aligned: boolean;
  };
  external_intact: readonly (typeof F2_FORTIOS_CREATE_EXTERNAL_INTACT)[number][];
  motivos: readonly string[];
};

type PlaybookHwRow = {
  slug: string;
  content_hash: string | null;
  homologation_status: string;
  active: boolean;
  lab_only: boolean;
};

function snapshotBase(
  checks: F2FortiosCreatePreflightSnapshot["checks"],
  partial: {
    verdict: F2FortiosCreatePreflightSnapshot["verdict"];
    block_code: F2FortiosCreatePreflightSnapshot["block_code"];
    motivos: readonly string[];
  },
): F2FortiosCreatePreflightSnapshot {
  return {
    gate_id: F2_FORTIOS_GATE_ID,
    go_real_session: false,
    verdict: partial.verdict,
    block_code: partial.block_code,
    checks,
    external_intact: [...F2_FORTIOS_CREATE_EXTERNAL_INTACT],
    motivos: partial.motivos,
  };
}

export function deviceIdEhUuidF2Fortios(deviceId: string): boolean {
  return UUID_RE.test(deviceId.trim());
}

/**
 * Rejeita flags otimistas de UX que alegam GO ou contradizem o factual.
 * Create nunca confia só em booleanos do caller para autorizar live.
 */
export function assertFlagsOtimistasConsistentesCreateF2Fortios(
  factual: F2FortiosCreatePreflightSnapshot,
  optimistic: F2FortiosLivePrereqInput | null | undefined,
  claimGoRealSession = false,
): void {
  if (claimGoRealSession) {
    throw new DomainError(409, "f2_fortios_go_implicito_proibido");
  }
  if (!optimistic) return;

  const live = avaliarPreRequisitosLiveF2Fortios(optimistic);
  if (live.verdict === "GO_REAL_SESSION") {
    // UX GO nunca autoriza create como live — fail-closed explícito.
    throw new DomainError(409, "f2_fortios_go_implicito_proibido");
  }
  if (factual.verdict === "PRECHECK_FAIL" && factual.block_code) {
    // Flags otimistas não mascaram falha factual (ex.: HW/hash/WRITE).
    if (
      optimistic.hwHomologated &&
      !factual.checks.hw_homologated_pg
    ) {
      throw new DomainError(409, "PENDING_HW_HOMOLOGATION");
    }
    if (
      optimistic.playbookHashAligned &&
      !factual.checks.playbook_hash_aligned
    ) {
      throw new DomainError(409, "PRECHECK_PLAYBOOK_HASH_DIVERGE");
    }
    if (
      optimistic.writeCredentialPresent &&
      !factual.checks.write_alias_cataloged
    ) {
      throw new DomainError(409, "f2_fortios_write_ausente");
    }
  }
}

/**
 * Avalia pré-conds factuais (PG + catálogo de código). Sem leitura de cofre / Forti.
 */
export async function avaliarPrecondsFatuaisCreateF2Fortios(
  tx: postgres.TransactionSql,
  deviceId: string,
  binding: BindingLabF2FortiosPreflight | null | undefined,
): Promise<F2FortiosCreatePreflightSnapshot> {
  const checks: F2FortiosCreatePreflightSnapshot["checks"] = {
    device_id_uuid: false,
    write_alias_cataloged: false,
    write_distinct_from_ro: false,
    binding_lab_class: false,
    hw_homologated_code: false,
    hw_homologated_pg: false,
    playbook_hash_aligned: false,
  };

  if (!deviceIdEhUuidF2Fortios(deviceId)) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "requisicao_malformada",
      motivos: ["device_id_nao_uuid"],
    });
  }
  checks.device_id_uuid = true;

  if (binding?.lab_class !== F2_FORTIOS_LAB_CLASS_HW) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "alvo_nao_laboratorio",
      motivos: ["binding_lab_class_invalido"],
    });
  }
  checks.binding_lab_class = true;

  const [writeAlias] = await tx<{ id: string; status: string }[]>`
    select id, status
      from credential
     where alias = ${F2_FORTIOS_ALIAS_WRITE}
       and status = 'ativa'
     limit 1`;
  if (!writeAlias) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "f2_fortios_write_ausente",
      motivos: ["alias_write_ausente"],
    });
  }
  checks.write_alias_cataloged = true;

  const [roAlias] = await tx<{ id: string; status: string }[]>`
    select id, status
      from credential
     where alias = ${F2_FORTIOS_ALIAS_RO}
       and status = 'ativa'
     limit 1`;
  // Bind rules: WRITE catalogado e distinto de RO (paridade write-binding).
  // RO ausente não é reseed de cofre — só metadata; se ausente, bind seria impossível.
  if (!roAlias || roAlias.id === writeAlias.id) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "f2_fortios_write_ausente",
      motivos: [!roAlias ? "alias_ro_ausente_metadata" : "write_igual_ro"],
    });
  }
  checks.write_distinct_from_ro = true;

  const hwCodeOk = F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS.every((s) =>
    ehPlaybookHwF2FortiosHomologado(s),
  );
  checks.hw_homologated_code = hwCodeOk;
  if (!hwCodeOk) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "PENDING_HW_HOMOLOGATION",
      motivos: ["hw_slug_nao_homologado_codigo"],
    });
  }

  const slugs = [...F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS];
  const rows = await tx<PlaybookHwRow[]>`
    select slug, content_hash, homologation_status, active, lab_only
      from automation_playbook
     where slug = any(${slugs})
       and active = true
       and lab_only = true`;

  if (rows.length < slugs.length) {
    return snapshotBase(checks, {
      verdict: "PRECHECK_FAIL",
      block_code: "PENDING_HW_HOMOLOGATION",
      motivos: ["hw_playbook_ausente_pg"],
    });
  }

  for (const slug of slugs) {
    const row = rows.find((r) => r.slug === slug);
    if (!row || row.homologation_status !== "homologado") {
      return snapshotBase(checks, {
        verdict: "PRECHECK_FAIL",
        block_code: "PENDING_HW_HOMOLOGATION",
        motivos: [`hw_nao_homologado_pg:${slug}`],
      });
    }
  }
  checks.hw_homologated_pg = true;

  for (const slug of slugs) {
    const row = rows.find((r) => r.slug === slug)!;
    const pin = F2_FORTIOS_HW_CONTENT_HASH_PINS[slug];
    const hash = (row.content_hash ?? "").trim().toLowerCase();
    const align = avaliarAlinhamentoHashPlaybookF2Fortios({
      diskHash: pin,
      catalogHash: hash,
    });
    if (!align.ok) {
      return snapshotBase(checks, {
        verdict: "PRECHECK_FAIL",
        block_code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
        motivos: [`hash_diverge:${slug}`, ...align.motivos],
      });
    }
  }
  checks.playbook_hash_aligned = true;

  return snapshotBase(checks, {
    verdict: "PRECHECK_PASS_FACTUAL",
    block_code: null,
    motivos: ["precheck_factual_ok_sem_go_real_session"],
  });
}

/**
 * Fail-closed: lança DomainError se factual falhar.
 * Devolve snapshot sanitizado para auditoria (sem segredo).
 */
export async function assertPrecondsFatuaisCreateF2Fortios(
  tx: postgres.TransactionSql,
  deviceId: string,
  binding: BindingLabF2FortiosPreflight | null | undefined,
  opts?: {
    optimisticLive?: F2FortiosLivePrereqInput | null;
    claimGoRealSession?: boolean;
  },
): Promise<F2FortiosCreatePreflightSnapshot> {
  const snapshot = await avaliarPrecondsFatuaisCreateF2Fortios(
    tx,
    deviceId,
    binding,
  );

  // Flags otimistas: rejeitar GO implícito / inconsistência (mesmo se factual OK
  // para o GO claim; se factual FAIL, também rejeita flags que mascarariam).
  assertFlagsOtimistasConsistentesCreateF2Fortios(
    snapshot,
    opts?.optimisticLive,
    opts?.claimGoRealSession === true,
  );

  if (snapshot.verdict === "PRECHECK_FAIL") {
    const code = snapshot.block_code ?? "PRECHECK_FAIL";
    if (code === "requisicao_malformada") {
      throw new DomainError(400, code);
    }
    throw new DomainError(409, code);
  }

  return snapshot;
}
