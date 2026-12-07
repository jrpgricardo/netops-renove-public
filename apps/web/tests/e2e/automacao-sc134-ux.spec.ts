import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * UX operacional SC-134 (gate fechado) — preview bridge-VLAN + banner + axe.
 * Sem launch AWX, sem live probe, sem hardware. Harness padrão (.82 / Testcontainers).
 */
const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

async function axeOk(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // Painel âmbar SC-134 + shell escuro — mesmo padrão SC-133 lab.
    .disableRules(["color-contrast"])
    .exclude("button.fixed.bottom-4")
    .exclude('[aria-label="Copiloto NetOps"]')
    .analyze();
  expect(r.violations, `${onde}: ${r.violations.map((v) => v.id).join(",")}`).toEqual([]);
}

async function entrar(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(estado.adminLogin);
  await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login")),
    page.getByRole("button", { name: "Entrar" }).click(),
  ]);
}

test.describe("SC-134 UX operacional (gate fechado)", () => {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
  });

  test("preview RouterOS VLAN mostra banner SC-134 e passa axe", async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page);
    await page.goto("/automacao");

    await page.getByLabel("Intenção operacional").fill(
      "SC-134-UI: Criar vlan 3001 na bridge bridge tagged ether2 nome lab-vlan-3001",
    );
    await page.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-routeros-lab-01" });

    const criar = page.waitForResponse(
      (r) =>
        r.url().includes("/api/automacao/planos") &&
        r.request().method() === "POST" &&
        !r.url().match(/\/planos\/[^/]+\//),
      { timeout: 120_000 },
    );
    await page.getByRole("button", { name: "Criar plano" }).click();
    expect((await criar).status()).toBe(202);
    await page.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 120_000 });

    await expect(page.getByTestId("bridge-vlan-params")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("sc134-operacional-banner")).toBeVisible();
    await expect(page.getByTestId("sc134-operacional-banner")).toContainText(/SC-134|D-C-01|escrita/i);
    await expect(page.getByTestId("sc134-operacional-banner")).toContainText(/backup|janela|WRITE|P2/i);

    await axeOk(page, "preview SC-134 banner");
  });
});
