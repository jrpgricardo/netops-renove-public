import { defineConfig } from "@playwright/test";

/**
 * SC-133 / T1240 — Playwright contra o Compose isolado `netops-awx-sc133-routeros`
 * (web em :23100 via overlays awx-sc133-validation). Sem Testcontainers, sem webServer local.
 *
 * Pré-requisitos (script `awx-sc133-e2e.sh`):
 * - stack UP (web+lab) com STATE_DIR em `/tmp/netops-awx-sc133-routeros`
 * - `tests/e2e/.e2e-state.json` com credenciais seedadas no PG do projeto
 * - `NETOPS_AWX_LAB_E2E=1`
 */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/automacao-awx-lab-sc133.spec.ts",
  timeout: 480_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env["PLAYWRIGHT_BASE_URL"] ?? "http://127.0.0.1:23100",
    trace: "retain-on-failure",
    locale: "pt-BR",
  },
});
