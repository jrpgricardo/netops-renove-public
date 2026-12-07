import { describe, expect, it } from "vitest";
import {
  CML_IOSXE_FEATURE_SET_IOL_TAG,
  CML_IOSXE_VLAN_L2_CAPABLE_TAG,
  CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG,
  CODIGO_FEATURE_SET_NAO_SUPORTA,
  avaliarFeatureSetCmlIosxeVlan,
  detectarMarcadoresIolXe,
} from "@/lib/automacao/cml-iosxe-feature-set.js";

describe("cml-iosxe-feature-set (F2 VLAN compat)", () => {
  it("detecta marcadores IOL-XE em model/OS", () => {
    expect(detectarMarcadoresIolXe("IOL-XE", null)).toBe(true);
    expect(detectarMarcadoresIolXe(null, "Cisco IOL XE Software")).toBe(true);
    expect(detectarMarcadoresIolXe("CSR1000v", "Cisco IOS Software [IOSXE]")).toBe(
      false,
    );
    // ioll2-xe (candidato L2) ≠ IOL-XE router: sem auto-capable e sem bloqueio permanente
    expect(detectarMarcadoresIolXe("ioll2-xe", null)).toBe(false);
    expect(detectarMarcadoresIolXe("ioll2-xe-17-18-02", null)).toBe(false);
  });

  it("IOL-XE router (tag) → bloqueado", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_FEATURE_SET_IOL_TAG, "lab_f1"],
      reportedModel: null,
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.codigo).toBe(CODIGO_FEATURE_SET_NAO_SUPORTA);
      expect(r.reason).toBe("tag_iol_ou_unsupported");
    }
  });

  it("tag unsupported → bloqueado", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG],
      reportedModel: null,
      osVersion: null,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.codigo).toBe(CODIGO_FEATURE_SET_NAO_SUPORTA);
      expect(r.reason).toBe("tag_iol_ou_unsupported");
    }
  });

  it("capable + tag IOL → IOL prevalece (bloqueado)", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG, CML_IOSXE_FEATURE_SET_IOL_TAG],
      reportedModel: "CSR1000v",
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.codigo).toBe(CODIGO_FEATURE_SET_NAO_SUPORTA);
      expect(r.reason).toBe("tag_iol_ou_unsupported");
    }
  });

  it("capable + unsupported → unsupported prevalece (bloqueado)", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG, CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG],
      reportedModel: null,
      osVersion: null,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("tag_iol_ou_unsupported");
  });

  it("discovery IOL marker → bloqueado mesmo com capable tag", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
      reportedModel: "IOL-XE",
      osVersion: null,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("discovery_iol_marker");
  });

  it("feature set desconhecido (sem capable) → bloqueado", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: ["lab_f1", "sc_cml_r"],
      reportedModel: null,
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("feature_set_desconhecido");
  });

  it("ioll2-xe sem capable → desconhecido (não auto-capable)", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: ["lab_f1"],
      reportedModel: "ioll2-xe",
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.codigo).toBe(CODIGO_FEATURE_SET_NAO_SUPORTA);
      expect(r.reason).toBe("feature_set_desconhecido");
    }
  });

  it("ioll2-xe + capable comprovado → permitido", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
      reportedModel: "ioll2-xe",
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r).toEqual({ ok: true, reason: "capable_tag" });
  });

  it("tags null / vazias → desconhecido (fail-closed)", () => {
    for (const tags of [null, undefined, []] as const) {
      const r = avaliarFeatureSetCmlIosxeVlan({
        tags,
        reportedModel: "CSR1000v",
        osVersion: "Cisco IOS Software [IOSXE]",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.codigo).toBe(CODIGO_FEATURE_SET_NAO_SUPORTA);
        expect(r.reason).toBe("feature_set_desconhecido");
      }
    }
  });

  it("IOS-XE homologado (capable tag, sem IOL) → permitido", () => {
    const r = avaliarFeatureSetCmlIosxeVlan({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG, "lab_f1"],
      reportedModel: "CSR1000v",
      osVersion: "Cisco IOS Software [IOSXE]",
    });
    expect(r).toEqual({ ok: true, reason: "capable_tag" });
  });

  it("contrato: módulo não exporta writer/auto-tag de capable", async () => {
    const mod = await import("@/lib/automacao/cml-iosxe-feature-set.js");
    const forbidden = Object.keys(mod).filter((k) =>
      /^(set|apply|write|mark|add|put|patch|create|homolog)/i.test(k)
      || /auto.?tag|taguear|ensureCapable|promoteCapable/i.test(k)
    );
    expect(forbidden).toEqual([]);
    expect(typeof mod.avaliarFeatureSetCmlIosxeVlan).toBe("function");
    expect(typeof mod.detectarMarcadoresIolXe).toBe("function");
  });
});
