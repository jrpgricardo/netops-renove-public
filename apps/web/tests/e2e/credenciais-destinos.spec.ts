import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Fase B · UI de cadastro de credencial RO e destino tenant.
 * Segredo sintético nunca deve aparecer no HTML após o POST.
 */
const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

async function axeOk(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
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

test.describe("Fase B — credenciais e destinos (UI)", () => {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
  });

  test("formulario de credencial: https_basic, sem eco de senha, axe", async ({ page }) => {
    await entrar(page);
    await page.goto("/credenciais");

    await expect(page.getByRole("heading", { name: "Credenciais" })).toBeVisible();
    // Fase 1: Credenciais saiu do SHELL_NAV — hub em Administração.
    await expect(page.getByRole("link", { name: "Administração" })).toBeVisible();
    await expect(page.getByTestId("credencial-create-form")).toBeVisible();
    await axeOk(page, "credenciais com formulario");

    const alias = `e2e-ro-${Date.now()}`;
    const user = `ro-e2e-${Date.now()}`;
    const senha = `e2e-senha-sintetica-${Date.now()}-xxxx`;

    await page.getByLabel("Apelido").fill(alias);
    await page.getByLabel("Tipo de autenticação").selectOption("https_basic");
    await page.getByLabel("Usuário (console RouterOS)").fill(user);
    await page.getByLabel("Senha (uma única vez)").fill(senha);
    await page.getByRole("button", { name: "Cadastrar no cofre" }).click();

    await expect(page.getByRole("status")).toContainText("cadastrada");
    await expect(page.getByRole("row", { name: new RegExp(alias) })).toBeVisible();

    const html = await page.content();
    expect(html, "senha ecoada na tela").not.toContain(senha);
    await expect(page.getByLabel("Senha (uma única vez)")).toHaveValue("");
  });

  test("formulario de destino host: sucesso generico, axe", async ({ page }) => {
    await entrar(page);
    await page.goto("/destinos");

    await expect(page.getByRole("heading", { name: "Destinos autorizados" })).toBeVisible();
    // Fase 1: Destinos saiu do SHELL_NAV — hub em Administração.
    await expect(page.getByRole("link", { name: "Administração" })).toBeVisible();
    await expect(page.getByTestId("destino-create-form")).toBeVisible();
    await axeOk(page, "destinos com formulario");

    // TEST-NET-3 — host sintético, sem equipamento real.
    const host = `203.0.113.${(Date.now() % 200) + 10}`;
    await page.getByLabel("Host de gerência").fill(host);
    await page.getByRole("button", { name: "Autorizar no ambiente" }).click();

    await expect(page.getByRole("status")).toContainText("cadastrado");
    await expect(page.getByRole("cell", { name: host, exact: true })).toBeVisible();
    await expect(page.getByLabel("Host de gerência")).toHaveValue("");

    const remover = page.getByRole("button", { name: new RegExp(`Remover destino ${host}`) });
    await expect(remover).toBeVisible();
    await remover.click();

    const dialog = page.getByTestId("destino-remover-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(host, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Confirmar remoção" }).click();

    await expect(page.getByRole("cell", { name: host, exact: true })).toHaveCount(0);
    await axeOk(page, "destinos apos remocao");
  });
});
