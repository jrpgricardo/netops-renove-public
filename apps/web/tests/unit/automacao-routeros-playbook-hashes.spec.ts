import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PLAYBOOKS_DIR = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks",
);

const SIM = [
  "lab_routeros_bridge_vlan.yml",
  "rollback_routeros_bridge_vlan.yml",
] as const;

const HW = [
  "lab_routeros_bridge_vlan_hw.yml",
  "rollback_routeros_bridge_vlan_hw.yml",
] as const;

function sha256Arquivo(nome: string): string {
  const bytes = readFileSync(join(PLAYBOOKS_DIR, nome));
  return createHash("sha256").update(bytes).digest("hex");
}

function texto(nome: string): string {
  return readFileSync(join(PLAYBOOKS_DIR, nome), "utf8");
}

describe("CONTENT_HASHES RouterOS (sim + T1271 HW)", () => {
  const tabela = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");

  const PINADOS = {
    "lab_routeros_bridge_vlan.yml":
      "c4ec97e3247a2f8884b3aa7e51fd305c8d3496729f8c6f2efcadb2c29870b968",
    "rollback_routeros_bridge_vlan.yml":
      "fc19279235054a97e7fca6e48ed5d095d424c69377de06a891864fd089d92e04",
    "lab_routeros_bridge_vlan_hw.yml":
      "44907c73186987e76fa2180436d5ded0c3c8a21d9f745864e02409e023e121b8",
    "rollback_routeros_bridge_vlan_hw.yml":
      "df50983f4a27a9476591cf656667267853b645abbf469978f15e8c39971ea1e1",
  } as const;

  for (const arquivo of [...SIM, ...HW]) {
    it(`${arquivo} tem SHA-256 alinhado à tabela e pin`, () => {
      const calculado = sha256Arquivo(arquivo);
      expect(tabela).toContain(arquivo);
      expect(tabela).toContain(calculado);
      expect(calculado).toBe(PINADOS[arquivo]);
      expect(calculado).toMatch(/^[0-9a-f]{64}$/);
    });
  }

  it("hashes HW são distintos dos do simulador HTTP:8490", () => {
    expect(PINADOS["lab_routeros_bridge_vlan_hw.yml"]).not.toBe(
      PINADOS["lab_routeros_bridge_vlan.yml"],
    );
    expect(PINADOS["rollback_routeros_bridge_vlan_hw.yml"]).not.toBe(
      PINADOS["rollback_routeros_bridge_vlan.yml"],
    );
  });

  it("playbook HW usa HTTPS :443 e extra_vars.target; nunca HTTP:8490", () => {
    for (const arquivo of HW) {
      const y = texto(arquivo);
      expect(y).toContain("https://{{ target }}:443");
      expect(y).toContain("no_log: true");
      expect(y).toContain("credential_injection.fields");
      expect(y).toContain("force_basic_auth");
      expect(y).not.toMatch(/http:\/\/\{\{\s*ansible_host/);
      expect(y).not.toMatch(/routeros_sim_port/);
      expect(y).toContain("'8490' not in");
      expect(y).toContain("https://{{ target }}:443");
      expect(y).not.toMatch(/\b192\.168\./);
      expect(y).not.toMatch(/\b10\.\d+\.\d+\.\d+\b/);
    }
  });

  it("inventário declara grupo HW lógico sem IP de bancada", () => {
    const inv = readFileSync(
      join(PLAYBOOKS_DIR, "../inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_routeros_vlan\]/);
    expect(inv).toMatch(/sim-routeros-vlan/);
    expect(inv).toMatch(/\[lab_routeros_vlan_hw\]/);
    expect(inv).toMatch(/lab-routeros-hw/);
    expect(inv).not.toMatch(/\b192\.168\./);
    expect(inv).not.toMatch(/\b10\.\d+\.\d+\.\d+\b/);
  });
});
