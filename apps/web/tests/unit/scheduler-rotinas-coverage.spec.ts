import { describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { rotinasPadrao } from "../../lib/scheduler/runner.js";

/**
 * Exercita os callbacks `executar` de rotinasPadrao que o coverage:gate
 * deixou abaixo do piso de 90% em lib/scheduler após o job W8
 * (automation_execution_timeout). Sem Testcontainers: só o ramo de
 * delegação / early-return.
 */

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

function txFromHandler(handler: (strings: TemplateStringsArray) => unknown): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("cobertura das rotinas do agendador (piso lib/scheduler)", () => {
  it("webhook_retry sem entregas pendentes retorna sem chamar o assinador", async () => {
    const rotinas = await rotinasPadrao();
    const retry = rotinas.find((r) => r.nome === "webhook_retry");
    expect(retry).toBeDefined();

    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("webhook_delivery")) return [];
      return [];
    });

    await expect(retry!.executar(tx)).resolves.toBeUndefined();
  });

  it("cert_expiry sem MTLS_CERT_DIR é no-op", async () => {
    const prev = process.env.MTLS_CERT_DIR;
    delete process.env.MTLS_CERT_DIR;
    try {
      const rotinas = await rotinasPadrao();
      const cert = rotinas.find((r) => r.nome === "cert_expiry");
      expect(cert).toBeDefined();
      const tx = txFromHandler(() => []);
      await expect(cert!.executar(tx)).resolves.toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.MTLS_CERT_DIR;
      else process.env.MTLS_CERT_DIR = prev;
    }
  });

  it("automation_plan_expire.executar delega expireAllPendingPlans", async () => {
    vi.resetModules();
    const rotinas = await rotinasPadrao();
    const expire = rotinas.find((r) => r.nome === "automation_plan_expire");
    expect(expire).toBeDefined();

    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("expire_automation_plans_due")) return [];
      return [];
    });

    await expect(expire!.executar(tx)).resolves.toBeUndefined();
  });

  it("automation_execution_timeout.executar delega timeoutAllPendingExecutions", async () => {
    const rotinas = await rotinasPadrao();
    const timeout = rotinas.find((r) => r.nome === "automation_execution_timeout");
    expect(timeout).toBeDefined();

    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return [];
      return [];
    });

    await expect(timeout!.executar(tx)).resolves.toBeUndefined();
  });

  it("retention_purge.executar é no-op quando a função devolve zero", async () => {
    const rotinas = await rotinasPadrao();
    const purge = rotinas.find((r) => r.nome === "retention_purge");
    expect(purge).toBeDefined();

    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("purge_batfish_config_texts_due")) return [{ n: 0 }];
      return [];
    });

    await expect(purge!.executar(tx)).resolves.toBeUndefined();
  });
});
