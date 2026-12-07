import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { selecionarPlataforma } from "./helpers/plataforma.js";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

/** Abre o <details> Cadastro sem toggle-fechar se já estiver aberto. */
async function abrirMenuCadastro(card: Locator): Promise<void> {
  const detalhes = card.locator("details").filter({ hasText: "Cadastro" });
  if ((await detalhes.getAttribute("open")) === null) {
    await detalhes.locator("summary").click();
  }
  await expect(detalhes).toHaveAttribute("open", "");
}

/** Pré-requisito sem UI neste incremento — allowlist e credencial inicial. */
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

/**
 * T444 · Dispositivos — formulário visual, edição, desvínculo e arquivamento.
 */
test.describe("dispositivos — formulário e acessibilidade", () => {
  test("cadastro, edição, desvínculo de credencial, arquivamento e painel /saude", async ({
    page,
  }) => {
    // Várias passagens axe + cadastro/edição/arquivamento: 60s do config estoura no CI.
    test.setTimeout(120_000);
    await entrar(page);

    const allow = await api(page, "POST", "/api/authorized-destinations", {
      kind: "prefix",
      value: "10.99.0.0/24",
    });
    expect(allow.status).toBe(201);

    const SEGREDO = `e2e-dev-${Date.now()}`;
    const cred = await api(page, "POST", "/api/credentials", {
      alias: "switch-e2e",
      authMethod: "ssh_password",
      secret: SEGREDO,
    });
    expect(cred.status).toBe(201);

    await page.goto("/dispositivos");
    await expect(page.getByRole("heading", { name: "Dispositivos" })).toBeVisible();
    await semViolacoes(page, "listagem inicial de dispositivos");

    await page.getByRole("button", { name: "Cadastrar dispositivo" }).click();
    await expect(page.getByRole("heading", { name: "Novo dispositivo" })).toBeVisible();
    await semViolacoes(page, "formulário de cadastro");

    await page.getByLabel("Nome", { exact: true }).fill("Switch E2E");
    await page.getByLabel("Endereço de gerenciamento").fill("10.99.0.10");
    await page.getByLabel("Porta", { exact: true }).fill("22");
    await page.getByRole("combobox", { name: "Fabricante", exact: true }).selectOption("cisco");
    await selecionarPlataforma(page, "ios-xe");
    await page.getByLabel("Tags").fill("core, piloto");
    await page.getByRole("combobox", { name: /Credencial vinculada/ }).selectOption({
      label: "switch-e2e",
    });

    const criar = page.waitForResponse(
      (r) => r.url().includes("/api/devices") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Salvar dispositivo" }).click();
    expect((await criar).status()).toBe(201);

    await expect(page.getByRole("status").filter({ hasText: "cadastrado" })).toBeVisible();
    const card = page.getByRole("listitem").filter({ hasText: "Switch E2E — 10.99.0.10:22" });
    await expect(card).toBeVisible();
    await expect(card.getByText("Não validado")).toBeVisible();
    await expect(card.getByText("credencial: switch-e2e")).toBeVisible();
    expect(await page.content()).not.toContain(SEGREDO);

    // Editar/Arquivar vivem dentro de <details> "Cadastro" (galeria NOC).
    await abrirMenuCadastro(card);
    await card.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByRole("heading", { name: "Editar dispositivo" })).toBeVisible();
    await semViolacoes(page, "formulário de edição");

    await page.getByLabel("Nome", { exact: true }).fill("Switch E2E renomeado");
    const salvar = page.waitForResponse(
      (r) => r.url().includes("/api/devices/") && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Salvar alterações" }).click();
    expect((await salvar).status()).toBe(200);

    const cardRenomeado = page
      .getByRole("listitem")
      .filter({ hasText: "Switch E2E renomeado — 10.99.0.10:22" });
    await expect(cardRenomeado).toBeVisible();

    await abrirMenuCadastro(cardRenomeado);
    await cardRenomeado.getByRole("button", { name: "Editar" }).click();
    await page.getByRole("button", { name: "Desvincular credencial" }).click();
    await expect(page.getByRole("heading", { name: "Desvincular credencial?" })).toBeVisible();
    await semViolacoes(page, "diálogo de desvínculo");

    const desvincular = page.waitForResponse(
      (r) => r.url().includes("/api/devices/") && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Confirmar" }).click();
    expect((await desvincular).status()).toBe(200);

    await expect(page.getByRole("status").filter({ hasText: /validação necessária/i })).toBeVisible();
    await expect(cardRenomeado.getByText("sem credencial")).toBeVisible();

    await page.goto("/saude");
    await expect(page.getByRole("heading", { name: "Dispositivos cadastrados" })).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "Switch E2E renomeado" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "Switch E2E renomeado" }).getByText("nunca validado"),
    ).toBeVisible();
    await semViolacoes(page, "painel de saúde com dispositivos");

    await page.goto("/dispositivos");
    const cardArquivar = page
      .getByRole("listitem")
      .filter({ hasText: "Switch E2E renomeado — 10.99.0.10:22" });
    await abrirMenuCadastro(cardArquivar);
    await cardArquivar.getByRole("button", { name: "Arquivar" }).click();
    await expect(page.getByRole("heading", { name: "Arquivar dispositivo?" })).toBeVisible();
    await semViolacoes(page, "diálogo de arquivamento");

    const arquivar = page.waitForResponse(
      (r) => r.url().includes("acao=archive") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirmar" }).click();
    expect((await arquivar).status()).toBe(204);

    // Prepare semeia outros dispositivos — não exigir ambiente vazio.
    await expect(
      page.getByRole("listitem").filter({ hasText: "Switch E2E renomeado" }),
    ).toHaveCount(0);
    await semViolacoes(page, "listagem após arquivamento");
  });

  test("validação local recusa endereço inválido sem chamar a API", async ({ page }) => {
    await entrar(page);
    await api(page, "POST", "/api/authorized-destinations", {
      kind: "prefix",
      value: "10.98.0.0/24",
    });

    await page.goto("/dispositivos");
    await page.getByRole("button", { name: "Cadastrar dispositivo" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Inválido");
    await page.getByLabel("Endereço de gerenciamento").fill("https://host.test");
    await page.getByRole("combobox", { name: "Fabricante", exact: true }).selectOption("cisco");
    await selecionarPlataforma(page, "ios-xe");

    await page.getByRole("button", { name: "Salvar dispositivo" }).click();
    await expect(page.locator("p[role=alert]")).toContainText("host ou IP");
    await semViolacoes(page, "erro de validação local");
  });
});
