import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

const CANDIDATO_MOCK = {
  id: "cand-e2e-0001",
  localDeviceId: "dev-local-001",
  localDeviceName: "Switch Reconciliação",
  nautobotExternalId: "11111111-2222-3333-4444-555555555555",
  nautobotName: "sw-core-01",
  nautobotSite: "DC-SP",
  nautobotAddress: "10.96.0.11",
  matchKind: "ip_site",
  status: "pending" as const,
  createdAt: "2026-09-01T12:00:00.000Z",
};

async function api(
  page: Page,
  metodo: string,
  rota: string,
  corpo?: unknown,
): Promise<{ status: number; texto: string }> {
  return page.evaluate(
    async ({ metodo, rota, corpo }) => {
      const r = await fetch(rota, {
        method: metodo,
        headers: { "content-type": "application/json" },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      });
      return { status: r.status, texto: await r.text() };
    },
    { metodo, rota, corpo },
  );
}

async function semViolacoes(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const resumo = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nó(s)`).join("; ");
  expect(r.violations, `violações em ${onde}: ${resumo}`).toEqual([]);
}

async function entrar(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(estado.adminLogin);
  await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  // Formulário browser → 303+Location (D1); API programática → 204.
  expect([204, 303]).toContain((await resposta).status());
  await page.waitForURL((u) => !u.pathname.includes("/login"));
}

const HISTORICO_SYNC_MOCK = {
  items: [
    {
      id: "run-e2e-001",
      connectorId: "con-e2e",
      status: "succeeded",
      startedAt: "2026-09-01T11:00:00.000Z",
      finishedAt: "2026-09-01T11:00:05.000Z",
      importedCount: 1,
      linkedCount: 0,
      conflictCount: 2,
      candidateCount: 1,
      errorSummary: null,
    },
  ],
};

function mockarReconciliacao(page: Page): void {
  const responderHistorico = async (route: Parameters<Page["route"]>[1] extends (r: infer R, ...a: infer _A) => unknown ? R : never) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(HISTORICO_SYNC_MOCK),
    });
  };

  void page.route("**/api/sync-runs**", responderHistorico);
  void page.route("**/api/connectors/*/sync?*", responderHistorico);

  void page.route("**/api/reconciliation/candidates?status=pending", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [CANDIDATO_MOCK] }),
    });
  });

  void page.route("**/api/connectors/*/sync", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        syncRunId: "run-e2e-002",
        imported: 1,
        linked: 1,
        conflicts: 0,
        candidates: 1,
        status: "succeeded",
        errorSummary: null,
      }),
    });
  });

  void page.route("**/api/reconciliation/candidates/*/resolve", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "confirmed", deviceId: CANDIDATO_MOCK.localDeviceId }),
    });
  });
}

/**
 * Incremento 3A · Reconciliação Nautobot — acessibilidade e fluxo com API mockada.
 */
test.describe("reconciliação — painel e acessibilidade", () => {
  test("seção de reconciliação, sync mockado e resolução de candidato", async ({ page }) => {
    await entrar(page);
    mockarReconciliacao(page);

    const allow = await api(page, "POST", "/api/authorized-destinations", {
      kind: "prefix",
      value: "10.96.0.0/24",
    });
    expect(allow.status).toBe(201);

    const SEGREDO = `e2e-reconc-${Date.now()}`;
    const cred = await api(page, "POST", "/api/credentials", {
      alias: "nautobot-e2e",
      authMethod: "api_token",
      secret: SEGREDO,
    });
    expect(cred.status).toBe(201);
    const credId = (JSON.parse(cred.texto) as { id: string }).id;

    const con = await api(page, "POST", "/api/connectors", {
      kind: "nautobot",
      baseUrl: "https://nautobot.e2e.test",
      credentialId: credId,
    });
    expect(con.status).toBe(201);

    const dev = await api(page, "POST", "/api/devices", {
      name: "Switch Reconciliação",
      managementAddress: "10.96.0.11",
      managementPort: 22,
      vendorId: "cisco",
      platformId: "ios-xe",
      site: "DC-SP",
    });
    expect(dev.status).toBe(201);

    await page.goto("/dispositivos");
    await expect(page.getByRole("heading", { name: "Reconciliação com Nautobot" })).toBeVisible();
    await semViolacoes(page, "seção de reconciliação");

    await expect(page.getByText(/2 conflito\(s\) detectado\(s\)/)).toBeVisible();
    await expect(page.getByText("Switch Reconciliação ↔ sw-core-01")).toBeVisible();
    const cardRecon = page
      .getByRole("listitem")
      .filter({ hasText: "Switch Reconciliação" });
    await expect(cardRecon.getByText(/origem: Manual/)).toBeVisible();
    await expect(cardRecon.getByText(/inventário: Reconciliação pendente/)).toBeVisible();

    const sync = page.waitForResponse(
      (r) => r.url().includes("/sync") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sincronizar inventário com o Nautobot" }).click();
    expect((await sync).status()).toBe(200);

    await expect(
      page.locator('[role="status"]').filter({ hasText: /Sincronização concluída/ }),
    ).toBeVisible();

    const resolver = page.waitForResponse(
      (r) => r.url().includes("/resolve") && r.request().method() === "POST",
    );
    await page
      .getByRole("button", {
        name: "Confirmar reconciliação de Switch Reconciliação com sw-core-01",
      })
      .click();
    expect((await resolver).status()).toBe(200);

    await expect(
      page.locator('[role="status"]').filter({ hasText: /confirmado/i }),
    ).toBeVisible();
    await expect(page.getByText("[NENHUM CANDIDATO PENDENTE]")).toBeVisible();
    await semViolacoes(page, "após resolução de candidato");
  });

  test("link para conectores e ausência de segredo na tela", async ({ page }) => {
    await entrar(page);
    mockarReconciliacao(page);

    await page.goto("/dispositivos");
    await expect(page.getByRole("link", { name: "Gerenciar conectores" })).toHaveAttribute(
      "href",
      "/conectores",
    );
    expect(await page.content()).not.toContain("token-do-simulado");
    await semViolacoes(page, "link de conectores");
  });
});
