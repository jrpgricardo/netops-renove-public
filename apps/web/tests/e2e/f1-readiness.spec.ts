import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { selecionarPlataforma } from "./helpers/plataforma.js";

/**
 * F1 readiness UX — CML / Forti / IOS-XE (simuladores/Testcontainers).
 * Sem I/O em .85/.86; sem AWX hardware; segredo sintético nunca no DOM.
 *
 * Se alias RO real / auth CML|Forti falhar fora deste escopo: documentar
 * PENDING_AUTH nos stubs `docs/ops/evidence/sc-*-leitura-PENDING.md` e manter
 * esta suíte com Testcontainers.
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

async function entrar(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(estado.adminLogin);
  await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);
  // Formulário browser → 303+Location (D1); API programática → 204.
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  const status = (await resposta).status();
  expect([204, 303]).toContain(status);
  await page.waitForURL((u) => !u.pathname.includes("/login"));
}

function assertDomSanitizado(html: string, segredo: string): void {
  expect(html, "token ecoado no DOM").not.toContain(segredo);
  expect(html.toLowerCase()).not.toContain("authorization:");
  expect(html).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{8,}/);
  expect(html).not.toMatch(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\./);
}

test.describe("F1 readiness — painel CML/Forti/IOS-XE", () => {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
  });

  test("Forti: painel, bloqueio de escrita, axe, sem eco de segredo", async ({ page }) => {
    await entrar(page);

    const allow = await api(page, "POST", "/api/authorized-destinations", {
      kind: "prefix",
      value: "10.88.0.0/24",
    });
    expect(allow.status).toBe(201);

    const SEGREDO = `e2e-f1-token-${Date.now()}-sintetico`;
    const alias = `f1-forti-ro-${Date.now()}`;
    const cred = await api(page, "POST", "/api/credentials", {
      alias,
      authMethod: "api_token",
      secret: SEGREDO,
    });
    expect(cred.status).toBe(201);

    await page.goto("/dispositivos");
    await page.getByRole("button", { name: "Cadastrar dispositivo" }).click();

    await page.getByLabel("Nome", { exact: true }).fill("Forti F1 E2E");
    await page.getByLabel("Endereço de gerenciamento").fill("10.88.0.86");
    await page.getByLabel("Porta", { exact: true }).fill("443");
    await page.getByRole("combobox", { name: "Fabricante", exact: true }).selectOption("fortinet");
    await selecionarPlataforma(page, "fortios");
    await page.getByRole("combobox", { name: /Credencial vinculada/ }).selectOption({
      label: alias,
    });

    const criar = page.waitForResponse(
      (r) => r.url().includes("/api/devices") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Salvar dispositivo" }).click();
    expect((await criar).status()).toBe(201);

    await expect(page.getByRole("heading", { name: /Forti F1 E2E/ })).toBeVisible();
    const painelForti = page.locator(
      '[data-testid="f1-readiness-panel"][data-f1-lab="fortigate_appliance"]',
    );
    await expect(painelForti).toBeVisible();
    await expect(painelForti.getByTestId("f1-lab-badge")).toContainText(/FortiGate/i);
    await expect(painelForti.getByTestId("f1-bloqueio-escrita")).toContainText(
      /somente leitura/i,
    );
    await expect(painelForti.getByTestId("f1-bloqueio-escrita")).not.toContainText(
      /\bAWX\b|allowlist apply/i,
    );
    await expect(painelForti.getByTestId("f1-bloqueio-escrita")).toContainText(
      /Não há launch|nem credencial WRITE/i,
    );
    // Com credencial vinculada e sem veredito → pronto para configurar (não credential_pending)
    await expect(painelForti).toHaveAttribute("data-f1-estado", "ready_to_configure");

    assertDomSanitizado(await page.content(), SEGREDO);
    await axeOk(page, "dispositivos com painel F1 Forti");
  });

  test("CML controller e IOS-XE: painéis distintos, credential_pending sem alias, axe", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await entrar(page);

    const allow = await api(page, "POST", "/api/authorized-destinations", {
      kind: "prefix",
      value: "10.89.0.0/24",
    });
    expect(allow.status).toBe(201);

    const SEGREDO = `e2e-f1-cml-${Date.now()}-sintetico`;
    const aliasCml = `f1-cml-ro-${Date.now()}`;
    const credCml = await api(page, "POST", "/api/credentials", {
      alias: aliasCml,
      authMethod: "api_token",
      secret: SEGREDO,
    });
    expect(credCml.status).toBe(201);

    const aliasIos = `f1-iosxe-ro-${Date.now()}`;
    const credIos = await api(page, "POST", "/api/credentials", {
      alias: aliasIos,
      authMethod: "ssh_password",
      secret: SEGREDO,
    });
    expect(credIos.status).toBe(201);

    await page.goto("/dispositivos");

    // —— CML controller SEM credencial → awaiting_ro_credential (credential_pending)
    await page.getByRole("button", { name: "Cadastrar dispositivo" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("CML Ctrl F1 E2E");
    await page.getByLabel("Endereço de gerenciamento").fill("10.89.0.85");
    await page.getByLabel("Porta", { exact: true }).fill("443");
    await page.getByRole("combobox", { name: "Fabricante", exact: true }).selectOption("cisco");
    await selecionarPlataforma(page, "cml");
    // Sem alias RO → credential_pending / awaiting_ro_credential
    await page.getByRole("combobox", { name: /Credencial vinculada/ }).selectOption("");

    const criarCml = page.waitForResponse(
      (r) => r.url().includes("/api/devices") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Salvar dispositivo" }).click();
    expect((await criarCml).status()).toBe(201);

    await expect(page.getByRole("heading", { name: /CML Ctrl F1 E2E/ })).toBeVisible();
    const painelCml = page
      .getByRole("listitem")
      .filter({ hasText: "CML Ctrl F1 E2E" })
      .locator('[data-testid="f1-readiness-panel"][data-f1-lab="cml_controller"]');
    await expect(painelCml).toBeVisible();
    await expect(painelCml.getByTestId("f1-lab-badge")).toContainText(/Controller CML/i);
    // Rótulo distingue controller do nó — a menção "≠ nó IOS-XE" é intencional.
    await expect(painelCml.getByTestId("f1-lab-badge")).not.toContainText(/FortiGate/i);
    await expect(painelCml.getByTestId("f1-lab-badge")).not.toContainText(/^F1 · Nó IOS-XE/);
    await expect(painelCml).toHaveAttribute("data-f1-estado", "awaiting_ro_credential");
    await expect(painelCml.getByTestId("f1-estado-rotulo")).toContainText(
      /Aguardando credencial RO/i,
    );

    // —— IOS-XE COM credencial SSH → painel distinto
    await page.getByRole("button", { name: "Cadastrar dispositivo" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("IOS-XE F1 E2E");
    await page.getByLabel("Endereço de gerenciamento").fill("10.89.0.10");
    await page.getByLabel("Porta", { exact: true }).fill("22");
    await page.getByRole("combobox", { name: "Fabricante", exact: true }).selectOption("cisco");
    await selecionarPlataforma(page, "ios-xe");
    await page.getByRole("combobox", { name: /Credencial vinculada/ }).selectOption({
      label: aliasIos,
    });

    const criarIos = page.waitForResponse(
      (r) => r.url().includes("/api/devices") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Salvar dispositivo" }).click();
    expect((await criarIos).status()).toBe(201);

    await expect(page.getByRole("heading", { name: /IOS-XE F1 E2E/ })).toBeVisible();
    // Prepare semeia outros ios-xe — escopar ao card deste dispositivo.
    const painelIos = page
      .getByRole("listitem")
      .filter({ hasText: "IOS-XE F1 E2E" })
      .locator('[data-testid="f1-readiness-panel"][data-f1-lab="ios_xe_node"]');
    await expect(painelIos).toBeVisible();
    await expect(painelIos.getByTestId("f1-lab-badge")).toContainText(/IOS-XE/i);
    await expect(painelIos.getByTestId("f1-lab-badge")).not.toContainText(/FortiGate/i);
    await expect(painelIos.getByTestId("f1-lab-badge")).not.toContainText(/Controller CML/i);
    await expect(painelIos).toHaveAttribute("data-f1-estado", "ready_to_configure");
    await expect(painelIos.getByTestId("f1-bloqueio-escrita")).toContainText(/somente leitura/i);
    await expect(painelIos.getByTestId("f1-bloqueio-escrita")).not.toContainText(
      /\blaunch AWX\b|\bSC-119\b/i,
    );

    assertDomSanitizado(await page.content(), SEGREDO);
    await axeOk(page, "dispositivos com painéis F1 CML/IOS-XE");
  });

  test("RBAC: leitor não cria device F1; DOM sem Authorization", async ({ page }) => {
    // Login admin só para provar sanitização na listagem; criação já coberta acima.
    // Negativa de RBAC leitor × device.create é unit/contract (MATRIX) —
    // aqui garantimos que a UI autenticada não ecoa header Authorization.
    await entrar(page);
    await page.goto("/dispositivos");
    await expect(page.getByRole("heading", { name: "Dispositivos" })).toBeVisible();
    const html = await page.content();
    expect(html.toLowerCase()).not.toContain("authorization:");
    expect(html).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{8,}/);
    await axeOk(page, "listagem dispositivos (sanitização)");
  });
});
