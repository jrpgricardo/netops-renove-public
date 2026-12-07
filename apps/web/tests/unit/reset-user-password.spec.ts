import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Contrato de segurança do wrapper de redefinição administrativa.
 * Não executa a redefinição real nem exige TTY interativo além da
 * recusa por argumentos / ausência de top-level await.
 */
const WEB_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REPO = path.resolve(WEB_ROOT, "../..");
const SCRIPT_TS = path.join(REPO, "db/maintenance/reset_user_password.ts");
const SCRIPT_SH = path.join(REPO, "db/maintenance/reset_user_password.sh");
const SCRIPT_SQL = path.join(REPO, "db/maintenance/reset_user_password.sql");
const NODE = process.execPath;

const envMinimo: NodeJS.ProcessEnv = {
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  NODE_ENV: "test",
};

describe("reset_user_password — contrato de segurança", () => {
  it("artefatos versionados existem e o shell é executável", () => {
    expect(fs.existsSync(SCRIPT_TS)).toBe(true);
    expect(fs.existsSync(SCRIPT_SH)).toBe(true);
    expect(fs.existsSync(SCRIPT_SQL)).toBe(true);
    expect(fs.statSync(SCRIPT_SH).mode & 0o111).toBeTruthy();
  });

  it("TypeScript: TTY sem eco, Argon2id, confirmação REDEFINIR, alvo fixo", () => {
    const src = fs.readFileSync(SCRIPT_TS, "utf8");
    expect(src).toContain('openSync("/dev/tty"');
    expect(src).toContain('stty", ["-echo"');
    expect(src).toContain("hashPassword");
    expect(src).toContain('=== "REDEFINIR"');
    expect(src).toContain('TARGET_LOGIN = "admin@renove.test"');
    expect(src).toContain("netops_admin");
    expect(src).toContain("wipe(");
    expect(src).toContain("sanitizeOutput");
    expect(src).toContain("ALLOWED_ENV");
    expect(src).not.toMatch(/^await /m);
    expect(src).toMatch(/main\(\)\.catch\(/);
    // Segredo não via env/argv tipados
    expect(src).not.toMatch(/process\.env\.(PASSWORD|SECRET|ADMIN_PASS|NOVO_SEGREDO)/i);
    expect(src).not.toMatch(/writeFileSync|mkdtemp|os\.tmpdir/);
    expect(src).not.toContain("INSERT INTO organization");
    expect(src).not.toContain("INSERT INTO environment");
    expect(src).not.toContain("INSERT INTO app_user");
  });

  it("SQL: só admin@renove.test; zera falhas; revoga sessões; audita sem segredo; sem recreate", () => {
    const sql = fs.readFileSync(SCRIPT_SQL, "utf8");
    expect(sql).toContain("admin@renove.test");
    expect(sql).toContain("login fora do alvo autorizado");
    expect(sql).toContain("password_hash = p.admin_hash");
    expect(sql).toContain("failed_attempts = 0");
    expect(sql).toContain("locked_until = NULL");
    expect(sql).toMatch(/UPDATE\s+session/i);
    expect(sql).toContain("revoked_at = now()");
    expect(sql).toContain("admin_password_reset_maintenance");
    expect(sql).toContain("sessions_revoked");
    expect(sql).toContain("argon2id");
    expect(sql).not.toMatch(/INSERT\s+INTO\s+organization/i);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+environment/i);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+app_user/i);
    expect(sql).not.toMatch(/DROP\s+(TABLE|DATABASE|SCHEMA)/i);
    // hash só no UPDATE; auditoria jsonb nunca referencia admin_hash/password_hash
    const auditBlock = sql.slice(sql.indexOf("INSERT INTO audit_log"));
    expect(auditBlock).not.toContain("admin_hash");
    expect(auditBlock).not.toContain("password_hash");
  });

  it("shell recusa argumentos", () => {
    const sh = fs.readFileSync(SCRIPT_SH, "utf8");
    expect(sh).toContain("$# -ne 0");
    expect(sh).toContain("sem argumentos");
    expect(sh).toContain("set +x");

    const r = spawnSync("bash", [SCRIPT_SH, "nao-redefina"], {
      cwd: REPO,
      encoding: "utf8",
      env: envMinimo,
      timeout: 10_000,
    });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    expect(r.status).toBe(2);
    expect(out).toMatch(/sem argumentos/);
    expect(out).not.toMatch(/\$argon2id\$/i);
  });

  it("TypeScript recusa argumentos sem exigir TTY de senha", () => {
    const r = spawnSync(NODE, ["--import", "tsx", SCRIPT_TS, "nao-redefina"], {
      cwd: WEB_ROOT,
      encoding: "utf8",
      env: envMinimo,
      timeout: 30_000,
    });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    expect(out, out).not.toMatch(/Top-level await/i);
    expect(out).not.toMatch(/\$argon2id\$/i);
    expect(r.status).toBe(2);
    expect(out).toMatch(/sem argumentos/);
  });
});
