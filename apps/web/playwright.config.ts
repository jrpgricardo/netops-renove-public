import { defineConfig } from "@playwright/test";
import { execSync } from "node:child_process";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  assertNextBuildAtualizado,
  caminhoMigrations,
  fingerprintMigrations,
} from "./tests/e2e/helpers/e2e-env-guard.js";

/**
 * O `webServer` do Playwright é iniciado ANTES do `globalSetup`, então ele não
 * herda as variáveis que o setup define. A saída é preparar o mundo aqui, na
 * carga do config: os contêineres sobem, o estado vai para arquivo, e o
 * servidor recebe as variáveis já resolvidas.
 */
const WEB_ROOT = import.meta.dirname;
const ESTADO = join(WEB_ROOT, "tests/e2e/.e2e-state.json");
const BUILD_ID = join(WEB_ROOT, ".next/BUILD_ID");
if (!existsSync(BUILD_ID)) {
  throw new Error(
    "E2E exige build de produção: rode `DATABASE_URL=… BAO_ADDR=… BAO_TOKEN=… pnpm --filter web build` " +
      "antes de `playwright test`. Sem `.next/BUILD_ID`, `next start` falha e o probe de " +
      "`/api/health` em :3100 parece 5xx/timeout (a rota rasa em si sempre responde 200).",
  );
}
assertNextBuildAtualizado(WEB_ROOT, BUILD_ID);

const fpAtual = fingerprintMigrations(caminhoMigrations(WEB_ROOT));

if (existsSync(ESTADO)) {
  const bruto = JSON.parse(readFileSync(ESTADO, "utf8")) as {
    migrationsFingerprint?: string;
    containers?: { postgres?: string; vault?: string };
  };
  if (bruto.migrationsFingerprint !== fpAtual) {
    for (const id of Object.values(bruto.containers ?? {})) {
      if (typeof id !== "string") continue;
      try {
        execSync(`docker stop ${id}`, { stdio: "ignore" });
      } catch {
        /* já parado ou id inválido */
      }
    }
    rmSync(ESTADO, { force: true });
  }
}

if (!existsSync(ESTADO)) {
  execSync("pnpm exec tsx tests/e2e/prepare.ts", {
    cwd: WEB_ROOT,
    stdio: "inherit",
    /**
     * Ryuk DESABILITADO para o preparo, e a razão é a mecânica dele: o reaper
     * derruba os contêineres pouco depois que o processo criador encerra. Aqui o
     * processo criador É o preparo — ele termina de propósito, e os contêineres
     * precisam sobreviver para o servidor e os testes usarem. Sem isto, o banco
     * some no meio da jornada e o sintoma é `ECONNREFUSED` numa porta que
     * existia segundos antes.
     *
     * Quem os derruba é `global-teardown.ts`, pelos identificadores gravados no
     * estado — lifecycle explícito, que é o que este arquivo já assumia.
     */
    env: { ...process.env, TESTCONTAINERS_RYUK_DISABLED: "true" },
  });
}
const estado = JSON.parse(readFileSync(ESTADO, "utf8")) as {
  databaseUrl: string;
  baoAddr: string;
  baoToken: string;
};

/**
 * T063/T065 · Jornada ponta a ponta e acessibilidade.
 *
 * O servidor Next é subido pelo próprio Playwright, contra PostgreSQL e
 * OpenBao reais preparados no `globalSetup`. A alternativa — encadear os
 * handlers das rotas — já é o que os testes de integração fazem; ela deixaria
 * de fora exatamente a camada que só existe aqui: renderização, formulários,
 * navegação e o cookie percorrendo o navegador.
 *
 * `reuseExistingServer: false` mesmo em desenvolvimento: um servidor
 * pré-existente apontaria para outro banco, e o teste passaria ou falharia por
 * uma razão que não é a que ele investiga.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // a jornada é sequencial por natureza: cada passo depende do anterior
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    locale: "pt-BR",
  },
  webServer: {
    command: "pnpm exec next start --port 3100 --hostname 127.0.0.1",
    url: "http://127.0.0.1:3100/api/health",
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      DATABASE_URL: estado.databaseUrl,
      BAO_ADDR: estado.baoAddr,
      BAO_TOKEN: estado.baoToken,
      // Sonda rápida: o teste não deve esperar 30 s para ver a saúde preenchida.
      HEALTH_PROBE_INTERVAL_MS: "3000",
      // Suíte sequencial reutiliza 127.0.0.1 — piso prod (10/min) envenena specs.
      NETOPS_E2E_LOGIN_RATE_LIMIT: "500",
    },
  },
});
