import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOGIN_ERRO_GENERICO } from "../../lib/auth/login-ui-messages";

/**
 * Inc 4.1 · UX de falha no login (SR-010).
 *
 * Credenciais de falha são sempre sintéticas. O arquivo de estado só fornece o
 * *identificador* do usuário existente — nunca o segredo real — para o caso
 * "senha errada". Sucesso com segredo do estado permanece em `login-post.spec.ts`.
 *
 * 500 real exige falha de infra; 429 real esgota o limitador in-memory do
 * `webServer` compartilhado e envenena specs posteriores. Por isso o caso
 * 429/500 usa interceptação pontual só para provar que a UI não diferencia
 * status — a mensagem é a mesma constante genérica.
 */
const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/** Identificador do admin de E2E — deliberadamente sem `adminSecret`. */
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
};

const MENSAGEM_FALHA_GENERICA = LOGIN_ERRO_GENERICO;

const LOGIN_INEXISTENTE = "usuario-inexistente-e2e@renove.test";
const SENHA_SINTETICA_INVALIDA = "senha-sintetica-invalida-e2e-1";

async function axeOk(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(r.violations, `${onde}: ${r.violations.map((v) => v.id).join(",")}`).toEqual([]);
}

async function submeterLogin(
  page: Page,
  login: string,
  password: string,
): Promise<import("@playwright/test").Response> {
  await page.getByLabel("Identificador").fill(login);
  await page.getByLabel("Segredo de acesso").fill(password);
  const loginResp = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  return loginResp;
}

async function assertPermaneceEmLoginSemSessao(page: Page): Promise<void> {
  expect(page.url()).toMatch(/\/login\/?$/);
  expect(page.url()).not.toContain("/api/auth/login");

  const alerta = page.getByTestId("login-erro");
  await expect(alerta).toHaveText(MENSAGEM_FALHA_GENERICA);
  await expect(alerta).toHaveAttribute("role", "alert");

  const cookies = await page.context().cookies();
  expect(
    cookies.find((c) => c.name === "netops_session"),
    "falha de login não deve emitir cookie de sessão",
  ).toBeUndefined();
}

test.describe("Inc 4.1 login UX — falha (SR-010)", () => {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
  });

  test("axe na página /login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "NetworkAI", level: 1 })).toBeVisible();
    await axeOk(page, "login");
  });

  test("usuário inexistente + senha inválida: permanece em /login, mensagem genérica, sem sessão", async ({
    page,
  }) => {
    await page.goto("/login");

    const res = await submeterLogin(page, LOGIN_INEXISTENTE, SENHA_SINTETICA_INVALIDA);
    expect(res.status()).toBe(401);

    await assertPermaneceEmLoginSemSessao(page);
  });

  test("usuário existente + senha sintética errada: mesma mensagem e URL /login", async ({
    page,
  }) => {
    expect(estado.adminLogin, "adminLogin ausente no .e2e-state.json").toBeTruthy();

    await page.goto("/login");

    const res = await submeterLogin(page, estado.adminLogin, SENHA_SINTETICA_INVALIDA);
    expect(res.status()).toBe(401);

    await assertPermaneceEmLoginSemSessao(page);

    // Indistinguível do caso inexistente: mesmo texto (SR-010).
    await expect(page.getByTestId("login-erro")).toHaveText(MENSAGEM_FALHA_GENERICA);
  });

  test("429 e 500 (resposta simulada) compartilham a mesma mensagem de UI que 401", async ({
    page,
  }) => {
    /**
     * Não esgotamos o limitador real (10/min) nem derrubamos o banco: isso
     * contaminaria o `webServer` compartilhado. A UI já mapeia 401/429/500
     * para a mensagem genérica; aqui só confirmamos o caminho de renderização.
     */
    await page.goto("/login");

    for (const status of [429, 500] as const) {
      await page.route("**/api/auth/login", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({
            error: status === 429 ? "limite_de_tentativas" : "erro_interno",
          }),
        });
      });

      await page.getByLabel("Identificador").fill(LOGIN_INEXISTENTE);
      await page.getByLabel("Segredo de acesso").fill(SENHA_SINTETICA_INVALIDA);
      const loginResp = page.waitForResponse(
        (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Entrar" }).click();
      const res = await loginResp;
      expect(res.status()).toBe(status);

      await assertPermaneceEmLoginSemSessao(page);
      await page.unroute("**/api/auth/login");
      // Limpa o alerta para a próxima iteração (novo submit).
      await page.goto("/login");
    }
  });
});
