import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Integridade / idempotência dos helpers de hash do catálogo AWX lab
 * (ADR-0034 `content_hash` · CONTENT_HASHES.md · hash_playbooks.sh).
 *
 * Sem I/O DB — só disco. Republicação no catálogo = T1422 (Integrator).
 */

const PLAYBOOKS_DIR = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks",
);

/** Tip pós-T1417 (Jinja subnet fail-closed) — alinhado a CONTENT_HASHES.md. */
const TIP_FORTI_ADDRESS = {
  sim_ida: "b82039c01a9919b4be9e6937a1ec7af083a2ca1b91e70991be7bc6e5ea429c05",
  sim_rb: "861cb4623f0e4e6027a045bb04fb4b8d4ca23af753f9aa3f535b268a9588a2e8",
  hw_ida: "759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0",
  hw_rb: "82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036",
} as const;

/** Hash pré-T1417 ainda possível em DB/AWX até T1421/T1422 — ≠ tip. */
const LEGACY_HW_IDA_PRE_JINJA =
  "80c43bfa3b19b8b317bbd1ced83e8c2b55f224e6ac58d23d0fd5faac2489eee5";

const CATALOGADOS = [
  "lab_iosxe_vlan.yml",
  "lab_fortios_fw_policy.yml",
  "rollback_iosxe_vlan.yml",
  "rollback_fortios_fw_policy.yml",
  "lab_routeros_bridge_vlan.yml",
  "rollback_routeros_bridge_vlan.yml",
  "lab_routeros_bridge_vlan_hw.yml",
  "rollback_routeros_bridge_vlan_hw.yml",
  "lab_cml_iosxe_vlan.yml",
  "rollback_cml_iosxe_vlan.yml",
  "lab_fortios_address_object.yml",
  "rollback_fortios_address_object.yml",
  "lab_fortios_address_object_hw.yml",
  "rollback_fortios_address_object_hw.yml",
] as const;

function sha256Arquivo(nome: string): string {
  return createHash("sha256")
    .update(readFileSync(join(PLAYBOOKS_DIR, nome)))
    .digest("hex");
}

function hashesDaTabela(): Map<string, string> {
  const md = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");
  const out = new Map<string, string>();
  for (const line of md.split("\n")) {
    const m = line.match(/`([a-z0-9_]+\.yml)`\s*\|\s*`([0-9a-f]{64})`/);
    if (m) out.set(m[1]!, m[2]!);
  }
  return out;
}

describe("catálogo CONTENT_HASHES — integridade / idempotência", () => {
  it("SHA-256 é idempotente: mesmo arquivo → mesmo digest em duas leituras", () => {
    for (const arquivo of [
      "lab_fortios_address_object.yml",
      "lab_fortios_address_object_hw.yml",
    ] as const) {
      expect(sha256Arquivo(arquivo)).toBe(sha256Arquivo(arquivo));
      expect(sha256Arquivo(arquivo)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("todos os playbooks catalogados têm hash único na tabela", () => {
    const tabela = hashesDaTabela();
    expect(tabela.size).toBeGreaterThanOrEqual(CATALOGADOS.length);
    const digests = [...tabela.values()];
    expect(new Set(digests).size).toBe(digests.length);
  });

  it("disco alinha CONTENT_HASHES para cada playbook listado", () => {
    const tabela = hashesDaTabela();
    for (const arquivo of CATALOGADOS) {
      const registrado = tabela.get(arquivo);
      expect(registrado, arquivo).toBeDefined();
      expect(sha256Arquivo(arquivo)).toBe(registrado);
    }
  });

  it("Forti address tip: sim b82039c0… · HW 75990095… (≠ policy · ≠ legacy 80c43bfa)", () => {
    expect(sha256Arquivo("lab_fortios_address_object.yml")).toBe(
      TIP_FORTI_ADDRESS.sim_ida,
    );
    expect(sha256Arquivo("rollback_fortios_address_object.yml")).toBe(
      TIP_FORTI_ADDRESS.sim_rb,
    );
    expect(sha256Arquivo("lab_fortios_address_object_hw.yml")).toBe(
      TIP_FORTI_ADDRESS.hw_ida,
    );
    expect(sha256Arquivo("rollback_fortios_address_object_hw.yml")).toBe(
      TIP_FORTI_ADDRESS.hw_rb,
    );
    expect(TIP_FORTI_ADDRESS.hw_ida).not.toBe(LEGACY_HW_IDA_PRE_JINJA);
    expect(TIP_FORTI_ADDRESS.sim_ida).not.toBe(TIP_FORTI_ADDRESS.hw_ida);
    expect(TIP_FORTI_ADDRESS.sim_ida).not.toBe(
      sha256Arquivo("lab_fortios_fw_policy.yml"),
    );
  });

  it("distingue simulador HTTP · HW Forti · CML · RouterOS (hashes cruzados)", () => {
    const simForti = sha256Arquivo("lab_fortios_address_object.yml");
    const hwForti = sha256Arquivo("lab_fortios_address_object_hw.yml");
    const policy = sha256Arquivo("lab_fortios_fw_policy.yml");
    const cml = sha256Arquivo("lab_cml_iosxe_vlan.yml");
    const iosxeSim = sha256Arquivo("lab_iosxe_vlan.yml");
    const rosSim = sha256Arquivo("lab_routeros_bridge_vlan.yml");
    const rosHw = sha256Arquivo("lab_routeros_bridge_vlan_hw.yml");

    const set = new Set([
      simForti,
      hwForti,
      policy,
      cml,
      iosxeSim,
      rosSim,
      rosHw,
    ]);
    expect(set.size).toBe(7);
  });
});

describe("homologarPlaybook — integridade do gate (reuso T1077)", () => {
  it("CONTENT_HASHES documenta nova versão sem sobrescrever (T1422)", () => {
    const md = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");
    expect(md).toMatch(/nunca sobrescreva/i);
    expect(md).toMatch(/nova versão/i);
    expect(md).toContain("lab_fortios_address_object.yml");
    expect(md).toContain("lab_fortios_address_object_hw.yml");
    expect(md).toContain(TIP_FORTI_ADDRESS.sim_ida);
    expect(md).toContain(TIP_FORTI_ADDRESS.hw_ida);
  });
});
