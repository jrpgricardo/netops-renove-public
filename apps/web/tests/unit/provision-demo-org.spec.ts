import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * O wrapper mora fora de `apps/web` e o tsx da VM emite CJS. Top-level await
 * quebra o arranque antes de qualquer TTY.
 *
 * Usa `node --import tsx` (entry do pacote) em vez do binário `tsx` CLI: o CLI
 * cria servidor IPC em /tmp que pode falhar com EPERM/EADDRINUSE. Evita também
 * `tsx/esm`, que no Node 22 Linux cai em ERR_REQUIRE_CYCLE_MODULE ao carregar
 * o .ts via require(esm).
 */
const WEB_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = path.resolve(WEB_ROOT, "../../db/maintenance/provision_demo_org.ts");
const NODE = process.execPath;

describe("provision_demo_org.ts (arranque CJS)", () => {
  it("não usa top-level await", () => {
    const src = fs.readFileSync(SCRIPT, "utf8");
    expect(src).not.toMatch(/^await /m);
    expect(src).toMatch(/main\(\)\.catch\(/);
  });

  it("inicia via tsx sem erro de top-level await", () => {
    // Ambiente mínimo de propósito (sem herdar o processo pai). NODE_ENV é
    // exigido por @types/node em ProcessEnv — valor fixo de teste, sem segredo.
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      NODE_ENV: "test",
    };
    const r = spawnSync(NODE, ["--import", "tsx", SCRIPT, "nao-provisione"], {
      cwd: WEB_ROOT,
      encoding: "utf8",
      env,
      timeout: 30_000,
    });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    expect(out, out).not.toMatch(/Top-level await/i);
    expect(out).not.toMatch(/\$argon2id\$/i);
    expect(r.status).toBe(2);
    expect(out).toMatch(/sem argumentos/);
  });
});
