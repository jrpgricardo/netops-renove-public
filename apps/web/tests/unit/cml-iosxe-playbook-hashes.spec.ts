import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PLAYBOOKS_DIR = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks",
);

const CML = ["lab_cml_iosxe_vlan.yml", "rollback_cml_iosxe_vlan.yml"] as const;

function sha256Arquivo(nome: string): string {
  const bytes = readFileSync(join(PLAYBOOKS_DIR, nome));
  return createHash("sha256").update(bytes).digest("hex");
}

function texto(nome: string): string {
  return readFileSync(join(PLAYBOOKS_DIR, nome), "utf8");
}

describe("CONTENT_HASHES CML IOS-XE VLAN HW (F2 prep)", () => {
  const tabela = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");

  const PINADOS = {
    "lab_cml_iosxe_vlan.yml":
      "f5473f4b0d24ac8cdc26740308a997c39babb0652514c98813d9b4cfbc071db3",
    "rollback_cml_iosxe_vlan.yml":
      "7d9354d569a62585cdf873e5b219b3a46389a3c98302bdb68678bb75cdf4ea24",
  } as const;

  for (const arquivo of CML) {
    it(`${arquivo} tem SHA-256 alinhado à tabela e pin`, () => {
      const calculado = sha256Arquivo(arquivo);
      expect(tabela).toContain(arquivo);
      expect(tabela).toContain(calculado);
      expect(calculado).toBe(PINADOS[arquivo]);
      expect(calculado).toMatch(/^[0-9a-f]{64}$/);
    });
  }

  it("playbook HW usa SSH target runtime; recusa simulador :8470", () => {
    for (const arquivo of CML) {
      const y = texto(arquivo);
      expect(y).toContain("hosts: lab_cml_iosxe_vlan");
      expect(y).toContain("{{ target }}");
      expect(y).toContain("no_log: true");
      expect(y).toContain("credential_injection");
      expect(y).toContain("'8470' not in");
      expect(y).not.toMatch(/http:\/\/\{\{\s*ansible_host/);
      expect(y).not.toMatch(/iosxe_sim_port/);
      expect(y).not.toMatch(/\b192\.168\./);
    }
  });

  it("T1392: ida usa vlan_name; sem vars['name']", () => {
    const ida = texto("lab_cml_iosxe_vlan.yml");
    expect(ida).toMatch(/vlan_name/);
    expect(ida).toMatch(/vlan_label:\s*"\{\{\s*vlan_name/);
    expect(ida).not.toMatch(/vars\['name'\]/);
  });

  it("hashes CML são distintos do simulador HTTP", () => {
    const sim = sha256Arquivo("lab_iosxe_vlan.yml");
    expect(PINADOS["lab_cml_iosxe_vlan.yml"]).not.toBe(sim);
  });

  it("inventário declara grupo lógico CML sem IP de bancada", () => {
    const inv = readFileSync(
      join(PLAYBOOKS_DIR, "../inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_cml_iosxe_vlan\]/);
    expect(inv).toMatch(/lab-cml-iosxe-hw/);
    expect(inv).not.toMatch(/\b192\.168\./);
  });
});
