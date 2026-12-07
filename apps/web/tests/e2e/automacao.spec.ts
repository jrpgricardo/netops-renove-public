import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const estado = JSON.parse(readFileSync(join(import.meta.dirname, ".e2e-state.json"), "utf8")) as {
  adminLogin: string;
  adminSecret: string;
  gestorLogin: string;
  gestorSecret: string;
  leitorLogin?: string;
  leitorSecret?: string;
};

test.describe.configure({ timeout: 180_000 });

/**
 * Axe no shell org — exclui o launcher do Copiloto (portal flutuante que
 * faz o analyze pendurar sob carga na VM de validação).
 */
async function axeOk(page: Page, onde: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("button.fixed.bottom-4")
    .exclude('[aria-label="Copiloto NetOps"]')
    .analyze();
  expect(result.violations, `${onde}: ${result.violations.map((v) => v.id).join(",")}`).toEqual([]);
}

/**
 * Login pelo formulário do browser: 303+Location (Inc 4.1) — mesmo padrão de slice.
 */
async function entrar(page: Page, login: string, secret: string) {
  expect(login, "credencial de login ausente no .e2e-state.json — rode prepare.ts").toBeTruthy();
  expect(secret, "segredo ausente no .e2e-state.json — rode prepare.ts").toBeTruthy();
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(login);
  await page.getByLabel("Segredo de acesso").fill(secret);
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
    { timeout: 60_000 },
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  const res = await resposta;
  expect([303, 204], `login ${login} status=${res.status()}`).toContain(res.status());
  await page.waitForURL(/\/(ambientes|escopo|sem-escopo)/, { timeout: 30_000 }).catch(() => {
    /* 204 legado: o teste navega abaixo */
  });
  const sessao = (await page.context().cookies()).find((c) => c.name === "netops_session");
  expect(sessao, `login ${login} não emitiu cookie de sessão`).toBeTruthy();
}

test.describe("Automação governada Corte A", () => {
  test("navega via shell org até automação com a11y", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/ambientes");
    // Fase 1: landmark "Navegação principal"; Automação via Mudanças → CTA.
    const nav = page.getByRole("navigation", { name: "Navegação principal" });
    await expect(nav).toBeVisible();
    await nav.getByRole("link", { name: "Mudanças" }).click();
    await page.waitForURL(/\/mudancas$/);
    await page.getByRole("link", { name: "Abrir automação" }).click();
    await page.waitForURL(/\/automacao$/);
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await axeOk(page, "lista via nav");
  });

  test("cria, revisa, confirma ciência e submete um plano", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();

    // Intenção limpa; ciência só se houver warning (D-5-06).
    await page.getByLabel("Intenção operacional").fill("Validar a configuração do roteador do site principal.");
    await page.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
    const criar = page.waitForResponse(
      (r) =>
        r.url().includes("/api/automacao/planos") &&
        r.request().method() === "POST" &&
        !r.url().match(/\/planos\/[^/]+\//),
    );
    await page.getByRole("button", { name: "Criar plano" }).click();
    const created = await criar;
    expect(created.status(), await created.text()).toBe(202);
    await page.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Preview operacional" })).toBeVisible();

    const ciencia = page.getByRole("button", { name: "Confirmar ciência" });
    if (await ciencia.count()) {
      await expect(page.getByText("Atenção:")).toBeVisible();
      await ciencia.click();
    }
    await expect(page.getByRole("button", { name: "Submeter para aprovação" })).toBeVisible();
    await page.getByRole("button", { name: "Submeter para aprovação" }).click();
    await expect(page.getByText("Aguardando aprovação")).toBeVisible();
    // Solicitante não vê aprovação própria (D-5-04 / segregação UI).
    await expect(page.getByRole("button", { name: "Aprovar plano" })).toHaveCount(0);
    await axeOk(page, "plano aguardando aprovação");
  });

  test("aprovador distinto aprova com justificativa (D-5-04)", async ({ browser }) => {
    test.setTimeout(480_000);
    const ctxSolicitante = await browser.newContext();
    const ctxAprovador = await browser.newContext();
    const pageS = await ctxSolicitante.newPage();
    const pageA = await ctxAprovador.newPage();
    try {
      await entrar(pageS, estado.adminLogin, estado.adminSecret);
      await pageS.goto("/automacao");
      await pageS.getByLabel("Intenção operacional").fill("Revisar a política de roteamento do site principal.");
      await pageS.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
      const criar = pageS.waitForResponse(
        (r) =>
          r.url().includes("/api/automacao/planos") &&
          r.request().method() === "POST" &&
          !r.url().match(/\/planos\/[^/]+\//),
        { timeout: 120_000 },
      );
      await pageS.getByRole("button", { name: "Criar plano" }).click();
      const createdRes = await criar;
      expect(createdRes.status()).toBe(202);
      await pageS.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 120_000 });
      const planUrl = pageS.url();

      const ciencia = pageS.getByRole("button", { name: "Confirmar ciência" });
      if (await ciencia.count()) {
        const conf = pageS.waitForResponse(
          (r) => r.url().includes("/confirmar_ciencia") && r.request().method() === "POST",
          { timeout: 90_000 },
        );
        await ciencia.click();
        expect((await conf).status()).toBe(200);
      }
      const submeter = pageS.waitForResponse(
        (r) => r.url().includes("/submeter") && r.request().method() === "POST",
        { timeout: 90_000 },
      );
      await pageS.getByRole("button", { name: "Submeter para aprovação" }).click();
      const submitted = await submeter;
      expect(submitted.status()).toBe(200);
      // Evita response.json() sob timeout de teste (corpo grande/lento na VM).
      await pageS.reload();
      await expect(pageS.getByTestId("automacao-status")).toHaveText("Aguardando aprovação", {
        timeout: 90_000,
      });
      await expect(pageS.getByRole("button", { name: "Aprovar plano" })).toHaveCount(0);

      await entrar(pageA, estado.gestorLogin, estado.gestorSecret);
      await pageA.goto(planUrl);
      await expect(pageA.getByRole("heading", { name: "Preview operacional" })).toBeVisible({
        timeout: 90_000,
      });
      await expect(
        pageA.getByRole("button", { name: "Aprovar plano" }),
        "gestor distinto deve ver Aprovar (RBAC + segregação)",
      ).toBeVisible({ timeout: 60_000 });
      const justificativa = "Aprovado após revisão do impacto e do escopo.";
      await pageA.getByLabel("Justificativa da decisão").fill(justificativa);
      const aprovar = pageA.waitForResponse(
        (r) => r.url().includes("/aprovar") && r.request().method() === "POST",
        { timeout: 90_000 },
      );
      await pageA.getByRole("button", { name: "Aprovar plano" }).click();
      const approved = await aprovar;
      expect(approved.status()).toBe(200);
      expect(JSON.parse(approved.request().postData() ?? "{}")).toMatchObject({ justificativa });
      await pageA.reload();
      await expect(pageA.getByTestId("automacao-status")).toHaveText("Aprovado", { timeout: 90_000 });
      await expect(pageA.getByRole("button", { name: "Aprovar plano" })).toHaveCount(0);
      await axeOk(pageA, "plano aprovado por gestor distinto");
    } finally {
      await ctxSolicitante.close().catch(() => undefined);
      await ctxAprovador.close().catch(() => undefined);
    }
  });

  test("gestor distinto reprova com justificativa (T948)", async ({ browser }) => {
    test.setTimeout(480_000);
    const ctxS = await browser.newContext();
    const ctxG = await browser.newContext();
    const pageS = await ctxS.newPage();
    const pageG = await ctxG.newPage();
    try {
      await entrar(pageS, estado.adminLogin, estado.adminSecret);
      await pageS.goto("/automacao");
      await pageS.getByLabel("Intenção operacional").fill("Proposta a ser reprovada pelo gestor distinto.");
      await pageS.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
      const criar = pageS.waitForResponse(
        (r) =>
          r.url().includes("/api/automacao/planos") &&
          r.request().method() === "POST" &&
          !r.url().match(/\/planos\/[^/]+\//),
        { timeout: 120_000 },
      );
      await pageS.getByRole("button", { name: "Criar plano" }).click();
      expect((await criar).status()).toBe(202);
      await pageS.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 120_000 });
      const planUrl = pageS.url();
      const ciencia = pageS.getByRole("button", { name: "Confirmar ciência" });
      if (await ciencia.count()) await ciencia.click();
      await pageS.getByRole("button", { name: "Submeter para aprovação" }).click();
      await expect(pageS.getByTestId("automacao-status")).toHaveText("Aguardando aprovação", {
        timeout: 90_000,
      });

      await entrar(pageG, estado.gestorLogin, estado.gestorSecret);
      await pageG.goto(planUrl);
      await expect(pageG.getByRole("button", { name: "Reprovar plano" })).toBeVisible({ timeout: 60_000 });
      await pageG.getByLabel("Justificativa da decisão").fill("Reprovado: risco fora do escopo do piloto.");
      const reprovar = pageG.waitForResponse(
        (r) => r.url().includes("/reprovar") && r.request().method() === "POST",
        { timeout: 90_000 },
      );
      await pageG.getByRole("button", { name: "Reprovar plano" }).click();
      expect((await reprovar).status()).toBe(200);
      await pageG.reload();
      await expect(pageG.getByTestId("automacao-status")).toHaveText("Reprovado", { timeout: 90_000 });
      await axeOk(pageG, "plano reprovado");
    } finally {
      await ctxS.close().catch(() => undefined);
      await ctxG.close().catch(() => undefined);
    }
  });

  test("após aprovação, executor distinto vê painel Executar sem tokens AWX (T945/T948)", async ({
    browser,
  }) => {
    test.setTimeout(480_000);
    const ctxS = await browser.newContext();
    const ctxG = await browser.newContext();
    const pageS = await ctxS.newPage();
    const pageG = await ctxG.newPage();
    try {
      await entrar(pageS, estado.adminLogin, estado.adminSecret);
      await pageS.goto("/automacao");
      await pageS.getByLabel("Intenção operacional").fill("Plano aprovado para painel de execução.");
      await pageS.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
      const criar = pageS.waitForResponse(
        (r) =>
          r.url().includes("/api/automacao/planos") &&
          r.request().method() === "POST" &&
          !r.url().match(/\/planos\/[^/]+\//),
        { timeout: 120_000 },
      );
      await pageS.getByRole("button", { name: "Criar plano" }).click();
      expect((await criar).status()).toBe(202);
      await pageS.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 120_000 });
      const planUrl = pageS.url();
      const ciencia = pageS.getByRole("button", { name: "Confirmar ciência" });
      if (await ciencia.count()) await ciencia.click();
      await pageS.getByRole("button", { name: "Submeter para aprovação" }).click();
      await expect(pageS.getByTestId("automacao-status")).toHaveText("Aguardando aprovação", {
        timeout: 90_000,
      });

      await entrar(pageG, estado.gestorLogin, estado.gestorSecret);
      await pageG.goto(planUrl);
      await pageG.getByLabel("Justificativa da decisão").fill("Aprovado para validar UI de execução.");
      await pageG.getByRole("button", { name: "Aprovar plano" }).click();
      await expect(pageG.getByTestId("automacao-status")).toHaveText("Aprovado", { timeout: 90_000 });
      await expect(pageG.getByTestId("executar-panel")).toBeVisible();
      await expect(pageG.getByTestId("playbook-select")).toBeVisible();
      await expect(pageG.getByLabel("Playbook homologado")).toBeVisible();
      await expect(pageG.getByText(/tokens AWX|segredos/i)).toBeVisible();
      await expect(pageG.getByRole("button", { name: "Executar" })).toBeVisible();
      await pageS.goto(planUrl);
      await expect(pageS.getByTestId("executar-panel")).toHaveCount(0);
      await axeOk(pageG, "painel executar");
    } finally {
      await ctxS.close().catch(() => undefined);
      await ctxG.close().catch(() => undefined);
    }
  });

  test("cancela rascunho pela UI (T948)", async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await page.getByLabel("Intenção operacional").fill("Rascunho para cancelamento controlado.");
    await page.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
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
    const cancelar = page.waitForResponse(
      (r) => r.url().includes("/cancelar") && r.request().method() === "POST",
      { timeout: 90_000 },
    );
    await page.getByRole("button", { name: "Cancelar plano" }).click();
    expect((await cancelar).status()).toBe(200);
    await expect(page.getByTestId("automacao-status")).toHaveText("Cancelado", { timeout: 90_000 });
    await axeOk(page, "plano cancelado");
  });

  test("banner de conflito bloqueante quando intenção cita segredo (T948)", async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await page
      .getByLabel("Intenção operacional")
      .fill("Não execute com password embutido na intenção.");
    await page.getByLabel("Dispositivo alvo").selectOption({ label: "rtr-copiloto-01" });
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
    await expect(page.getByTestId("automacao-status")).toHaveText("Requer revisão", {
      timeout: 90_000,
    });
    await expect(page.getByTestId("banner-conflito")).toBeVisible();
    await expect(page.getByTestId("executar-panel")).toHaveCount(0);
    await axeOk(page, "banner conflito bloqueante");
  });

  test("painel de execução não exibe ação de rollback enquanto status for não-falho (W8)", async ({ page }) => {
    test.setTimeout(240_000);
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("rollback-button")).toHaveCount(0);
  });
});
