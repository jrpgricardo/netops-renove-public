import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LAB_CLASSES } from "../../lib/automacao/types.js";

/**
 * Auditoria estrutural das migrations 0050–0054 (sem I/O DB).
 * Complementa CONTENT_HASHES / harness de integração.
 */

const MIGRATIONS = join(import.meta.dirname, "../../../../db/migrations");

function sql(nome: string): string {
  return readFileSync(join(MIGRATIONS, nome), "utf8");
}

describe("migrations 0050–0054 — estrutura / alinhamento LAB_CLASSES", () => {
  it("arquivos 0050–0054 existem no diretório de migrations", () => {
    const files = readdirSync(MIGRATIONS);
    for (const prefix of [
      "0050_catalogo_platform_cml",
      "0051_lab_cml_iosxe_vlan",
      "0052_automation_f2_cml_iosxe_write_session",
      "0053_automation_f2_fortios_write_session",
      "0054_lab_fortios_address_object_catalog",
    ]) {
      expect(files.some((f) => f.startsWith(prefix))).toBe(true);
    }
  });

  it("0050: platform cml com ON CONFLICT idempotente", () => {
    const s = sql("0050_catalogo_platform_cml.sql");
    expect(s).toMatch(/INSERT INTO platform/i);
    expect(s).toMatch(/'cml'/);
    expect(s).toMatch(/ON CONFLICT \(id\) DO NOTHING/);
    expect(s).toMatch(/device_type[\s\S]*'controller'|('controller')/);
  });

  it("0051 e 0053: CHECK lab_class cobre LAB_CLASSES (sem regressão em reaplicar 0051)", () => {
    const s51 = sql("0051_lab_cml_iosxe_vlan.sql");
    const s53 = sql("0053_automation_f2_fortios_write_session.sql");
    for (const lc of LAB_CLASSES) {
      expect(s51, `0051 falta ${lc}`).toContain(`'${lc}'`);
      expect(s53, `0053 falta ${lc}`).toContain(`'${lc}'`);
    }
  });

  it("0052/0053: sessão F2 idempotente (IF NOT EXISTS + DROP POLICY) e sem DELETE app", () => {
    for (const nome of [
      "0052_automation_f2_cml_iosxe_write_session.sql",
      "0053_automation_f2_fortios_write_session.sql",
    ] as const) {
      const s = sql(nome);
      expect(s).toMatch(/CREATE TABLE IF NOT EXISTS/);
      expect(s).toMatch(/CREATE INDEX IF NOT EXISTS/);
      expect(s).toMatch(/DROP POLICY IF EXISTS/);
      expect(s).toMatch(/FORCE ROW LEVEL SECURITY/);
      expect(s).toMatch(/GRANT SELECT, INSERT, UPDATE/);
      expect(s).toMatch(/REVOKE DELETE/);
      expect(s).not.toMatch(/GRANT[\s\S]*TO netops_worker/i);
    }
  });

  it("0054: address_object em command_class, vendor_write_limit e forbid_*", () => {
    const s = sql("0054_lab_fortios_address_object_catalog.sql");
    expect(s).toMatch(/'address_object'/);
    expect(s).toMatch(/fortios' AND command_class = 'address_object'/);
    expect(s).toMatch(/forbid_automation_playbook_invalid_pilot/);
    expect(s).toMatch(/address_object exige plataforma fortios/);
    expect(s).toMatch(
      /ALTER FUNCTION forbid_automation_playbook_invalid_pilot\(\) OWNER TO netops_owner/,
    );
    expect(s).not.toMatch(/INSERT INTO/i);
  });
});
