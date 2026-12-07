import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/devices/installation-allowlist.js", () => ({
  validarDestinoDeInstalacao: vi.fn(() => ({ ok: true, host: "192.0.2.85" })),
}));
vi.mock("../../lib/automacao/alignment.js", () => ({
  checkPlaybookAlignment: vi.fn(),
}));

import { checkPlaybookAlignment } from "../../lib/automacao/alignment.js";
import {
  CML_IOSXE_FEATURE_SET_IOL_TAG,
  CML_IOSXE_VLAN_L2_CAPABLE_TAG,
  CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG,
  CODIGO_FEATURE_SET_NAO_SUPORTA,
} from "../../lib/automacao/cml-iosxe-feature-set.js";
import { runPrecheck, precheckToDomainError } from "../../lib/automacao/precheck.js";

const align = vi.mocked(checkPlaybookAlignment);
const scope = { orgId: "org-1", environmentId: "env-1" };

const playbookHw = {
  id: "pb-cml",
  slug: "lab-cml-iosxe-vlan",
  active: true,
  command_class: "vlan",
  homologation_status: "homologado",
  lab_only: true,
  content_hash: "a".repeat(64),
};

/** IOL-XE histórico: F1 OK · F2 VLAN = F2_UNSUPPORTED_ON_IOL. */
const DEVICE_IOSXE_RO_LAB = "iosxe-ro-lab";
/** Candidato L2 homologado: único alvo F2 CML (SC-CML-IOSXE-W). */
const DEVICE_IOSXE_L2_CAND_LAB = "iosxe-l2-cand-lab";

const deviceBase = {
  id: "d-iosxe",
  name: DEVICE_IOSXE_RO_LAB,
  management_address: "192.0.2.85",
  credential_id: "cred-write",
  platform_id: "ios-xe",
  validation_state: "validated",
  archived_at: null,
  tags: [] as string[],
};

type TxOpts = {
  tags?: string[];
  reportedModel?: string | null;
  osVersion?: string | null;
  credAlias?: string;
  planParams?: Record<string, unknown>;
  slug?: string;
  deviceName?: string;
};

function txCml(opts: TxOpts = {}): postgres.TransactionSql {
  const tags = opts.tags ?? [];
  const device = {
    ...deviceBase,
    tags,
    name: opts.deviceName ?? deviceBase.name,
  };
  const slug = opts.slug ?? playbookHw.slug;
  const playbook = { ...playbookHw, slug };
  const params = opts.planParams ?? {
    vlan_id: 3101,
    name: "f2lab3101",
    state: "present",
  };
  return ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("automation_playbook")) {
      return Promise.resolve([playbook]);
    }
    if (q.includes("automation_plan_conflict") || q.includes("from device")) {
      return Promise.resolve([device]);
    }
    if (q.includes("from automation_plan") && q.includes("plan_structured")) {
      return Promise.resolve([{ plan_structured: { parameters: params } }]);
    }
    if (q.includes("from discovery_result")) {
      return Promise.resolve([
        {
          reported_model: opts.reportedModel ?? null,
          os_version: opts.osVersion ?? "Cisco IOS Software [IOSXE]",
        },
      ]);
    }
    if (q.includes("from credential") && q.includes("alias")) {
      return Promise.resolve([
        { alias: opts.credAlias ?? "cml-iosxe-lab-write" },
      ]);
    }
    if (q.includes("automation_device_backup_evidence")) {
      return Promise.resolve([{ captured_at: new Date() }]);
    }
    if (q.includes("automation_vendor_write_limit")) {
      return Promise.resolve([{ allowed: true }]);
    }
    if (q.includes("automation_inventory_binding")) {
      return Promise.resolve([{ lab_class: "lab_cml_iosxe_vlan" }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
}

describe("runPrecheck F2 CML feature set (fail-closed)", () => {
  beforeEach(() => {
    align.mockReset();
    align.mockResolvedValue({
      playbook_id: "pb-cml",
      result: "alinhado",
      template_found: true,
      hash_matches: true,
      inventory_lab_only: true,
      content_hash: playbookHw.content_hash,
      checked_at: new Date(),
    });
  });

  it("iosxe-ro-lab + IOL → F2_UNSUPPORTED_ON_IOL (feature_set_nao_suporta)", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: [CML_IOSXE_FEATURE_SET_IOL_TAG, CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG],
        credAlias: "cml-iosxe-lab-ro",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("IOL tag → feature_set_nao_suporta_operacao (antes de WRITE)", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: [CML_IOSXE_FEATURE_SET_IOL_TAG],
        credAlias: "cml-iosxe-lab-ro",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("capable + IOL tag → bloqueado (IOL não vira capable)", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG, CML_IOSXE_FEATURE_SET_IOL_TAG],
        reportedModel: "CSR1000v",
        credAlias: "cml-iosxe-lab-write",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("unsupported tag → bloqueado", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: [CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG],
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("marcador IOL em discovery → bloqueado mesmo com capable", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
        reportedModel: "IOL-XE",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("feature set desconhecido (sem capable) → bloqueado", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_RO_LAB,
        tags: ["lab_f1", "sc_cml_r"],
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_RO_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: CODIGO_FEATURE_SET_NAO_SUPORTA });
  });

  it("iosxe-l2-cand-lab capable + WRITE temporário autorizado → passa feature set", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_L2_CAND_LAB,
        tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
        reportedModel: "IOSvL2",
        credAlias: "cml-iosxe-lab-write",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_L2_CAND_LAB,
      { cmlWriteTemporarioAutorizado: true },
    );
    expect(r.ok).toBe(true);
  });

  it("capable + WRITE sem autorização → persistente proibido (pré-check não grava)", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_L2_CAND_LAB,
        tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
        reportedModel: "IOSvL2",
        credAlias: "cml-iosxe-lab-write",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_L2_CAND_LAB,
    );
    expect(r).toEqual({ ok: false, codigo: "cml_write_persistente_proibido" });
  });

  it("capable + RO em repouso passa o pré-check sem exigir WRITE persistente", async () => {
    const r = await runPrecheck(
      txCml({
        deviceName: DEVICE_IOSXE_L2_CAND_LAB,
        tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
        reportedModel: "IOSvL2",
        credAlias: "cml-iosxe-lab-ro",
      }),
      scope,
      "plan-1",
      "pb-cml",
      DEVICE_IOSXE_L2_CAND_LAB,
    );
    expect(r.ok).toBe(true);
  });

  it("precheckToDomainError mapeia feature_set e WRITE", () => {
    expect(precheckToDomainError(CODIGO_FEATURE_SET_NAO_SUPORTA).status).toBe(409);
    expect(precheckToDomainError("credencial_write_ausente").status).toBe(409);
    expect(precheckToDomainError("cml_write_persistente_proibido").status).toBe(409);
    expect(precheckToDomainError("parametro_invalido_lab_cml_iosxe_vlan").status).toBe(
      422,
    );
  });
});
