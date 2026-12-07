import { defineConfig } from "@playwright/test";

/**
 * SC-119 / T1083 — Playwright contra o Compose isolado `netops-awx-w3-validation`
 * (web em :23000). Sem Testcontainers, sem webServer local.
 *
 * Pré-requisitos (script `awx-w3-sc119-e2e.sh`):
 * - stack UP + T1028 aplicado
 * - `tests/e2e/.e2e-state.json` com credenciais seedadas no PG do projeto
 * - `NETOPS_AWX_LAB_E2E=1`
 */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/automacao-awx-lab-sc119.spec.ts",
  timeout: 480_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env["PLAYWRIGHT_BASE_URL"] ?? "http://127.0.0.1:23000",
    trace: "retain-on-failure",
    locale: "pt-BR",
  },
});
