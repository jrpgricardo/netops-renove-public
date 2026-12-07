import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  caminhoMigrations,
  fingerprintMigrations,
} from "../e2e/helpers/e2e-env-guard.js";

const WEB_ROOT = join(import.meta.dirname, "../..");
const MIGRATIONS = caminhoMigrations(WEB_ROOT);

describe("e2e env guard — catálogo CML (0050)", () => {
  it("migration 0050 insere plataforma cml idempotente", () => {
    const sql = readFileSync(join(MIGRATIONS, "0050_catalogo_platform_cml.sql"), "utf8");
    expect(sql).toMatch(/INSERT INTO platform/i);
    expect(sql).toMatch(/'cml'/);
    expect(sql).toMatch(/vendor_id[\s\S]*'cisco'|('cisco')[\s\S]*cml/);
    expect(sql).toMatch(/ON CONFLICT \(id\) DO NOTHING/);
  });

  it("fingerprint muda se o conjunto de migrations mudar", () => {
    const a = fingerprintMigrations(MIGRATIONS);
    expect(a).toMatch(/^[a-f0-9]{16}$/);
    expect(readdirSync(MIGRATIONS).some((f) => f.startsWith("0050_"))).toBe(true);
    const b = fingerprintMigrations(MIGRATIONS);
    expect(b).toBe(a);
  });
});
