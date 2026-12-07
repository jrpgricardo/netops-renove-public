import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ehPlaybookHwF2FortiosHomologado } from "@/lib/automacao/f2-fortios-prep.js";
import {
  F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS,
  playbookRequerSessaoEscritaF2Fortios,
} from "@/lib/automacao/f2-fortios-write-session.js";

const PLAYBOOKS_DIR = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks",
);

const HW = [
  "lab_fortios_address_object_hw.yml",
  "rollback_fortios_address_object_hw.yml",
] as const;

function sha256Arquivo(nome: string): string {
  return createHash("sha256")
    .update(readFileSync(join(PLAYBOOKS_DIR, nome)))
    .digest("hex");
}

function texto(nome: string): string {
  return readFileSync(join(PLAYBOOKS_DIR, nome), "utf8");
}

describe("CONTENT_HASHES FortiOS address object HW (estrutura)", () => {
  const tabela = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");

  const PINADOS = {
    "lab_fortios_address_object_hw.yml":
      "759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0",
    "rollback_fortios_address_object_hw.yml":
      "82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036",
  } as const;

  for (const arquivo of HW) {
    it(`${arquivo} tem SHA-256 alinhado à tabela e pin`, () => {
      const calculado = sha256Arquivo(arquivo);
      expect(tabela).toContain(arquivo);
      expect(tabela).toContain(calculado);
      expect(calculado).toBe(PINADOS[arquivo]);
    });
  }

  it("HW exige target runtime HTTPS e bloqueia sim/8480", () => {
    const y = texto("lab_fortios_address_object_hw.yml");
    expect(y).toContain("hosts: lab_fortios_address_object_hw");
    expect(y).toContain("https://{{ target }}:443");
    expect(y).toContain("'8480' not in (target | string)");
    expect(y).toContain("'http://' not in (target | string)");
    expect(y).toContain("^netops-lab-");
    expect(y).toContain("netops-f2:");
    expect(y).toContain("no_log: true");
    expect(y).toContain("vdom is not defined");
    expect(y).toContain("policyid is not defined");
    expect(y).not.toMatch(/firewall\/policy/);
    expect(y).not.toMatch(/fortios_sim_port/);
  });

  it("rollback HW DELETE ownership + pós-check 404", () => {
    const y = texto("rollback_fortios_address_object_hw.yml");
    expect(y).toContain("method: DELETE");
    expect(y).toContain("ownership_marker");
    expect(y).toContain("pos_check.status == 404");
    expect(y).toContain("no_log: true");
  });

  it("hashes HW distintos do simulador; catálogo HW homologado (≠ RO / ≠ live)", () => {
    expect(PINADOS["lab_fortios_address_object_hw.yml"]).not.toBe(
      sha256Arquivo("lab_fortios_address_object.yml"),
    );
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw")).toBe(
      true,
    );
    expect(playbookRequerSessaoEscritaF2Fortios("lab-fortios-address-object-hw")).toBe(
      true,
    );
    expect(F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS).toContain(
      "lab-fortios-address-object-hw",
    );
  });

  it("inventário HW lógico sem IP de appliance", () => {
    const inv = readFileSync(
      join(PLAYBOOKS_DIR, "../inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_fortios_address_object_hw\]/);
    expect(inv).toMatch(/lab-fortios-hw/);
    expect(inv).not.toMatch(/lab_fortios_address_object_hw[\s\S]*ansible_host=192/);
  });
});
