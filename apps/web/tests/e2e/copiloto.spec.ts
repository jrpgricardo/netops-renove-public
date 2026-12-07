import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/**
 * T627 + endurecimento UX Inc 4: smoke + axe + jornadas com seed fictício
 * (leitor, stale, indisponível, fontes). Sem equipamento real e sem LLM real.
 */
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
  leitorLogin: string;
  leitorSecret: string;
};

async function semViolacoes(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const resumo = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nó(s)`).join("; ");
  expect(r.violations, `violações em ${onde}: ${resumo}`).toEqual([]);
}

async function entrar(page: Page, login: string, secret: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(login);
  await page.getByLabel("Segredo de acesso").fill(secret);
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  // Formulário browser → 303+Location (D1); API programática → 204.
  expect([204, 303]).toContain((await resposta).status());
  await page.waitForURL((u) => !u.pathname.includes("/login"));
}

async function perguntar(page: Page, texto: string): Promise<void> {
  await page.getByLabel("Pergunta ao Copiloto").fill(texto);
  await page.getByRole("button", { name: "Enviar" }).click();
}

test.describe("Copiloto — Incremento 4 (UX)", () => {
  test("rota dedicada, launcher, drawer e estados de erro sem backend", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);

    await page.goto("/alertas");
    await expect(page.getByRole("heading", { name: "Alertas" })).toBeVisible();
    const launcher = page.getByRole("button", { name: "Copiloto" });
    await expect(launcher).toBeVisible();
    await semViolacoes(page, "rota /alertas com launcher fechado");

    await launcher.click();
    const drawer = page.getByRole("complementary", { name: "Copiloto NetOps" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel("Pergunta ao Copiloto")).toBeFocused();
    await expect(drawer.locator("p.font-mono").first()).toContainText("·");
    await expect(drawer.getByText("[COPILOTO PRONTO]")).toBeVisible();
    await semViolacoes(page, "drawer do Copiloto aberto");

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(launcher).toBeFocused();

    await page.goto("/copiloto");
    await expect(page.getByRole("heading", { name: "Copiloto" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copiloto" })).toHaveCount(0);
    await expect(page.getByText("[COPILOTO PRONTO]")).toBeVisible();
    await semViolacoes(page, "rota dedicada /copiloto");

    await perguntar(page, "Por que o roteador core está inválido?");
    await expect(
      page
        .locator('[role="log"]')
        .locator(
          'text=/\\[CONSULTA (NEGADA|NÃO REGISTRADA)\\]|\\[SEM PERMISSÃO PARA COPILOTO\\]|\\[COPILOTO INDISPONÍVEL\\]|\\[FATO\\]|\\[INFERÊNCIA\\]|\\[INDISPONÍVEL\\]/',
        )
        .first(),
    ).toBeVisible({ timeout: 15_000 });
    await semViolacoes(page, "rota /copiloto após resposta de sistema");

    const botoesProibidos = page.locator(
      '[role="log"] button:has-text("Executar"), [role="log"] button:has-text("Sincronizar"), [role="log"] button:has-text("Validar")',
    );
    await expect(botoesProibidos).toHaveCount(0);
  });

  test("admin vê fato/fonte e stale como indisponível; leitor vê conector indisponível", async ({
    page,
  }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/copiloto");

    await perguntar(page, "Qual o status do dispositivo rtr-copiloto-01?");
    await expect(
      page.locator('[role="log"]').locator("text=/\\[FATO\\]|\\[INFERÊNCIA\\]/").first(),
    ).toBeVisible({ timeout: 15_000 });
    // correlation_id em mono prova rastreabilidade da resposta (fonte/evidência).
    await expect(page.locator('[role="log"] .font-mono').first()).toBeVisible();
    // Corpo do assistente via markdown seguro (lista do mock → <li>; sem HTML cru).
    await expect(page.locator('[role="log"] .copilot-markdown').first()).toBeVisible({
      timeout: 5_000,
    });
    await expect(page.locator('[role="log"] .copilot-markdown li').first()).toBeVisible({
      timeout: 5_000,
    });
    await expect(page.locator('[role="log"] .copilot-markdown script')).toHaveCount(0);
    await semViolacoes(page, "/copiloto após fato");

    await perguntar(page, "Status do dispositivo 10.90.0.9");
    await expect(
      page
        .locator('[role="log"]')
        .locator("text=/\\[INDISPONÍVEL\\]|\\[DADOS DESATUALIZADOS\\]/")
        .first(),
    ).toBeVisible({ timeout: 15_000 });
    await semViolacoes(page, "/copiloto após stale");

    await page.goto("/login");
    await entrar(page, estado.leitorLogin, estado.leitorSecret);
    await page.goto("/copiloto");
    await perguntar(page, "Como está o conector Nautobot neste ambiente?");
    await expect(
      page
        .locator('[role="log"]')
        .locator("text=/\\[INDISPONÍVEL\\]|\\[SEM PERMISSÃO/")
        .first(),
    ).toBeVisible({ timeout: 15_000 });
    await semViolacoes(page, "/copiloto leitor sem connector.read");
  });
});
