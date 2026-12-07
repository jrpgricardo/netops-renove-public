import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ehPlaybookHwF2FortiosHomologado } from "@/lib/automacao/f2-fortios-prep.js";
import { F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS } from "@/lib/automacao/f2-fortios-write-session.js";

const PLAYBOOKS_DIR = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks",
);

const SIM = [
  "lab_fortios_address_object.yml",
  "rollback_fortios_address_object.yml",
] as const;

const HW = [
  "lab_fortios_address_object_hw.yml",
  "rollback_fortios_address_object_hw.yml",
] as const;

function sha256Arquivo(nome: string): string {
  const bytes = readFileSync(join(PLAYBOOKS_DIR, nome));
  return createHash("sha256").update(bytes).digest("hex");
}

function texto(nome: string): string {
  return readFileSync(join(PLAYBOOKS_DIR, nome), "utf8");
}

describe("CONTENT_HASHES FortiOS address object (F2 sim)", () => {
  const tabela = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");

  const PINADOS = {
    "lab_fortios_address_object.yml":
      "b82039c01a9919b4be9e6937a1ec7af083a2ca1b91e70991be7bc6e5ea429c05",
    "rollback_fortios_address_object.yml":
      "861cb4623f0e4e6027a045bb04fb4b8d4ca23af753f9aa3f535b268a9588a2e8",
  } as const;

  for (const arquivo of SIM) {
    it(`${arquivo} tem SHA-256 alinhado à tabela e pin`, () => {
      const calculado = sha256Arquivo(arquivo);
      expect(tabela).toContain(arquivo);
      expect(tabela).toContain(calculado);
      expect(calculado).toBe(PINADOS[arquivo]);
      expect(calculado).toMatch(/^[0-9a-f]{64}$/);
    });
  }

  it("ida cria address com ownership e pós-check present", () => {
    const y = texto("lab_fortios_address_object.yml");
    expect(y).toContain("hosts: lab_fortios_address_object");
    expect(y).toContain("/api/v2/cmdb/firewall/address");
    expect(y).toContain("netops-f2:");
    expect(y).toContain("correlation_id");
    expect(y).toContain("no_log: true");
    expect(y).toContain("credential_injection");
    expect(y).toContain("pos_check.status == 200");
    expect(y).toContain("policyid is not defined");
    expect(y).toContain("srcintf is not defined");
    expect(y).toContain("dstintf is not defined");
    expect(y).toContain("nat is not defined");
    expect(y).toContain("route is not defined");
    expect(y).toContain("vdom is not defined");
    expect(y).toContain("vdom_write is not defined");
    expect(y).toContain("^netops-lab-");
    expect(y).not.toMatch(/firewall\/policy/);
  });

  it("rollback DELETE só com ownership e pós-check 404", () => {
    const y = texto("rollback_fortios_address_object.yml");
    expect(y).toContain("hosts: lab_fortios_address_object");
    expect(y).toContain("method: DELETE");
    expect(y).toContain("netops_correlation");
    expect(y).toContain("ownership_marker");
    expect(y).toContain("pos_check.status == 404");
    expect(y).toContain("no_log: true");
    expect(y).not.toMatch(/firewall\/policy/);
  });

  it("hashes address são distintos do policy tipado", () => {
    const policy = sha256Arquivo("lab_fortios_fw_policy.yml");
    expect(PINADOS["lab_fortios_address_object.yml"]).not.toBe(policy);
  });

  it("inventário mapeia grupo address ao DNS sim-fortios-policy", () => {
    const inv = readFileSync(
      join(PLAYBOOKS_DIR, "../inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_fortios_address_object\]/);
    expect(inv).toMatch(/lab-fortios-address-sim/);
    expect(inv).toMatch(/ansible_host=sim-fortios-policy/);
    expect(inv).toMatch(/fortios_sim_port=8480/);
    expect(inv).not.toMatch(/\b192\.168\./);
  });
});

describe("CONTENT_HASHES FortiOS address object HW (F2 SC-FTG-W · catálogo homologado)", () => {
  const tabela = readFileSync(join(PLAYBOOKS_DIR, "CONTENT_HASHES.md"), "utf8");

  const PINADOS_HW = {
    "lab_fortios_address_object_hw.yml":
      "759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0",
    "rollback_fortios_address_object_hw.yml":
      "82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036",
  } as const;

  it("HW catalogado: ehPlaybookHwF2FortiosHomologado=true (≠ launch live)", () => {
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw")).toBe(
      true,
    );
    expect(
      ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw-rollback"),
    ).toBe(true);
    expect([...F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS]).toEqual([
      "lab-fortios-address-object-hw",
      "lab-fortios-address-object-hw-rollback",
    ]);
  });

  it("hashes HW são distintos dos do simulador HTTP:8480", () => {
    expect(sha256Arquivo("lab_fortios_address_object_hw.yml")).not.toBe(
      sha256Arquivo("lab_fortios_address_object.yml"),
    );
    expect(sha256Arquivo("rollback_fortios_address_object_hw.yml")).not.toBe(
      sha256Arquivo("rollback_fortios_address_object.yml"),
    );
  });

  it("create: POST address com ownership netops-f2 e prefixo netops-lab-", () => {
    const y = texto("lab_fortios_address_object_hw.yml");
    expect(y).toContain("hosts: lab_fortios_address_object_hw");
    expect(y).toContain("method: POST");
    expect(y).toContain("/api/v2/cmdb/firewall/address");
    expect(y).toContain("netops-f2:");
    expect(y).toContain("^netops-lab-");
    expect(y).toContain("https://{{ target }}:443");
    expect(y).toContain("no_log: true");
    expect(y).not.toMatch(/firewall\/policy/);
    expect(y).not.toMatch(/fortios_sim_port/);
    expect(y).not.toMatch(/\b192\.168\./);
  });

  it("exists: pré-check GET + create idempotente se ownership bate", () => {
    const y = texto("lab_fortios_address_object_hw.yml");
    expect(y).toContain("Pré-checagem — address já presente?");
    expect(y).toContain("pre_check.status == 200");
    expect(y).toContain("create idempotente");
    expect(y).toContain("when: pre_check.status == 404");
    expect(y).toContain("address_existe_sem_ownership");
  });

  it("absent: rollback exige pós-check 404 factual", () => {
    const y = texto("rollback_fortios_address_object_hw.yml");
    expect(y).toContain("method: DELETE");
    expect(y).toContain("pos_check.status == 404");
    expect(y).toContain("Confirmar address ausente");
  });

  it("timeout: uri declara timeout configurável (default 30s)", () => {
    for (const arquivo of HW) {
      const y = texto(arquivo);
      expect(y).toContain('fortios_uri_timeout: "{{ fortios_http_timeout | default(30) }}"');
      expect(y).toContain("timeout: \"{{ fortios_uri_timeout | int }}\"");
    }
  });

  it("invalid: assert rejeita name/target/credencial ausentes", () => {
    for (const arquivo of HW) {
      const y = texto(arquivo);
      expect(y).toContain("parametro_invalido");
      expect(y).toContain("target is defined");
      expect(y).toContain("credential_injection is defined");
      expect(y).toContain("^netops-lab-");
    }
  });

  it("rollback idempotente: 404 no pré-check não falha; DELETE só se present", () => {
    const y = texto("rollback_fortios_address_object_hw.yml");
    expect(y).toContain("when: pre_check.status == 200");
    expect(y).toContain("status_code: [200, 404]");
    expect(y).toContain("rollback idempotente");
    expect(y).toContain("pos_check.status == 404");
  });

  it("forbidden scope: bloqueia vdom/policy/NAT/route/interface", () => {
    for (const arquivo of HW) {
      const y = texto(arquivo);
      expect(y).toContain("policyid is not defined");
      expect(y).toContain("policy is not defined");
      expect(y).toContain("nat is not defined");
      expect(y).toContain("route is not defined");
      expect(y).toContain("interface is not defined");
      expect(y).toContain("vdom is not defined");
      expect(y).toContain("vdom_write is not defined");
      expect(y).toContain("srcintf is not defined");
      expect(y).toContain("dstintf is not defined");
    }
  });

  it("playbook HW usa HTTPS :443 + target; nunca HTTP:8480 / sim-fortios", () => {
    for (const arquivo of HW) {
      const y = texto(arquivo);
      expect(y).toContain("https://{{ target }}:443");
      expect(y).toContain("'8480' not in");
      expect(y).toContain("'sim-fortios' not in");
      expect(y).toContain("'http://' not in");
      expect(y).not.toMatch(/http:\/\/\{\{\s*ansible_host/);
      expect(y).not.toMatch(/fortios_sim_port/);
      expect(y).toMatch(/ehPlaybookHwF2FortiosHomologado/);
    }
  });

  it("inventário declara grupo HW lógico sem IP de bancada", () => {
    const inv = readFileSync(
      join(PLAYBOOKS_DIR, "../inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_fortios_address_object_hw\]/);
    expect(inv).toMatch(/lab-fortios-hw/);
    const blocoHw = inv.match(
      /\[lab_fortios_address_object_hw\][\s\S]*?(?=\n\[lab_|\n*$)/,
    )?.[0];
    expect(blocoHw).toBeDefined();
    expect(blocoHw).not.toMatch(/ansible_host=/);
    expect(blocoHw).not.toMatch(/fortios_sim_port/);
    expect(inv).not.toMatch(/\b192\.168\./);
    expect(inv).not.toMatch(/\b10\.\d+\.\d+\.\d+\b/);
  });

  it("tower_api cataloga slugs HW apontando aos YAMLs dedicados", () => {
    const tower = readFileSync(
      join(PLAYBOOKS_DIR, "../tower_api.py"),
      "utf8",
    );
    expect(tower).toContain('"lab-fortios-address-object-hw"');
    expect(tower).toContain('"lab-fortios-address-object-hw-rollback"');
    expect(tower).toContain("lab_fortios_address_object_hw.yml");
    expect(tower).toContain("rollback_fortios_address_object_hw.yml");
  });

  for (const arquivo of HW) {
    it(`${arquivo} tem SHA-256 alinhado à tabela e pin`, () => {
      const calculado = sha256Arquivo(arquivo);
      expect(tabela).toContain(arquivo);
      expect(tabela).toContain(calculado);
      expect(calculado).toBe(PINADOS_HW[arquivo]);
      expect(calculado).toMatch(/^[0-9a-f]{64}$/);
    });
  }
});
