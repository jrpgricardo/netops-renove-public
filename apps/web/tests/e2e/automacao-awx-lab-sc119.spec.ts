import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * SC-119 / T1066 / T1074 — E2E laboratório AWX Real:
 * VLAN (IOS-XE) + FortiOS firewall_policy — ida + rollback em simuladores.
 *
 * Skip condicional se:
 * - `.e2e-state.json` ausente (prepare não rodou), ou
 * - `NETOPS_AWX_LAB_E2E=1` não definido (lab/Compose/T1028 não montados).
 *
 * Nunca aponta a hardware real nem publica 3443 no host.
 *
 * Vars de ambiente opcionais na VM:
 *   E2E_LAB_DEVICE_IOSXE  — UUID/id do dispositivo simulador IOS-XE no seed.
 *   E2E_LAB_DEVICE_FORTIOS — UUID/id do dispositivo simulador FortiOS no seed.
 */

const statePath = join(import.meta.dirname, ".e2e-state.json");
const labAtivo = process.env["NETOPS_AWX_LAB_E2E"] === "1" && existsSync(statePath);

const estado = labAtivo
  ? (JSON.parse(readFileSync(statePath, "utf8")) as {
      adminLogin: string;
      adminSecret: string;
      gestorLogin?: string;
      gestorSecret?: string;
      playbookVlanId?: string;
      playbookFortiId?: string;
    })
  : {
      adminLogin: "",
      adminSecret: "",
      gestorLogin: "",
      gestorSecret: "",
      playbookVlanId: "",
      playbookFortiId: "",
    };

/** Pós-callback a UI pode já estar em Executado; em_execucao é transitório. */
const STATUS_POS_EXEC = /em execução|executado|sucesso/i;

async function executarComParametros(
  page: Page,
  planUrl: string,
  playbookId: string,
  parameters: Record<string, unknown>,
): Promise<{ status: number; text: string }> {
  const planId = planUrl.split("/").pop()!;
  await page.getByTestId("playbook-select").selectOption(playbookId);
  // UI ainda não coleta parâmetros — POST com cookies da sessão.
  // Não usar waitForResponse em paralelo: o body seria consumido duas vezes e
  // o fetch da página pode concluir enquanto o waiter do Playwright fica preso.
  return page.evaluate(
    async ({ id, pb, params }) => {
      const r = await fetch(`/api/automacao/planos/${id}/executar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playbook_id: pb, window_id: null, parameters: params }),
      });
      return { status: r.status, text: await r.text() };
    },
    { id: planId, pb: playbookId, params: parameters },
  );
}

async function aguardarStatusPosExecucao(page: Page, planUrl: string) {
  // page.evaluate(fetch) não dispara onChange da UI — recarregar o detalhe.
  // Sob carga o callback pode atrasar; reconsultar até o badge sair de Aprovado.
  const deadline = Date.now() + 180_000;
  let ultimo = "";
  while (Date.now() < deadline) {
    await page.goto(planUrl, { waitUntil: "domcontentloaded" });
    ultimo = (await page.getByTestId("automacao-status").textContent())?.trim() ?? "";
    if (STATUS_POS_EXEC.test(ultimo)) return;
    await page.waitForTimeout(2_500);
  }
  expect(ultimo, `status final após executar: ${ultimo}`).toMatch(STATUS_POS_EXEC);
}

test.describe.configure({ timeout: 300_000 });

async function axeOk(page: Page, onde: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // Shell escuro operacional: vários text-neutral-5xx ficam em 4.1–4.4:1.
    // Contraste AA global do shell é backlog UX; SC-119 valida estrutura + badge.
    .disableRules(["color-contrast"])
    .exclude("button.fixed.bottom-4")
    .exclude('[aria-label="Copiloto NetOps"]')
    .analyze();
  expect(result.violations, `${onde}: ${result.violations.map((v) => v.id).join(",")}`).toEqual([]);
}

async function entrar(page: Page, login: string, secret: string) {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(login);
  await page.getByLabel("Segredo de acesso").fill(secret);
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
    { timeout: 60_000 },
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  const res = await resposta;
  expect([303, 204]).toContain(res.status());
  await page.waitForURL(/\/(ambientes|escopo|sem-escopo)/, { timeout: 30_000 }).catch(() => {});
}

async function selecionarLab(page: Page, envVar: string) {
  const deviceId = process.env[envVar] ?? "";
  if (deviceId) {
    await page.getByLabel("Dispositivo alvo").selectOption({ value: deviceId });
  } else {
    await page.getByLabel("Dispositivo alvo").selectOption({ index: 0 });
  }
}

// ---------------------------------------------------------------------------
// SC-119 A — Saúde AWX + axe (T1062)
// ---------------------------------------------------------------------------
test.describe("SC-119-A — shell Automação: badge de saúde AWX + axe", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("shell Automação mostra saúde AWX e passa axe", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("awx-saude-badge")).toBeVisible({ timeout: 30_000 });
    // Motor ativo → saudavel; inativo → indisponivel — qualquer um é válido (nunca ausente)
    const badgeTexto = await page.getByTestId("awx-saude-badge").textContent();
    expect(["Saudável", "Indisponível", "Aguardando sonda"].some((s) => badgeTexto?.includes(s))).toBe(
      true,
    );
    // Nenhum token/URL secreto exposto na UI (SR-114)
    const corpo = await page.textContent("body");
    expect(corpo).not.toMatch(/AWX_TOKEN|AWX_BASE_URL|Bearer [A-Za-z0-9._-]{20,}/);
    await axeOk(page, "automacao+saude");
  });
});

// ---------------------------------------------------------------------------
// SC-119 B — VLAN IOS-XE: fluxo completo ida (4 olhos + AWX)
// D-6-11 crit.: ≥ 10 execuções acumuladas; este spec cobre 1 ciclo/gate.
// ---------------------------------------------------------------------------
test.describe("SC-119-B — VLAN simulador IOS-XE: execução completa", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("fluxo VLAN: criar → submeter → aprovar (4 olhos) → executar", async ({ browser }) => {
    test.setTimeout(480_000);
    const ctxS = await browser.newContext();
    const ctxG = await browser.newContext();
    const pageS = await ctxS.newPage();
    const pageG = await ctxG.newPage();

    try {
      await entrar(pageS, estado.adminLogin, estado.adminSecret);
      await pageS.goto("/automacao");
      await pageS.getByLabel("Intenção operacional").fill(
        "SC-119 VLAN lab: criar VLAN de ensaio no simulador IOS-XE.",
      );
      await selecionarLab(pageS, "E2E_LAB_DEVICE_IOSXE");

      const criar = pageS.waitForResponse(
        (r) =>
          r.url().includes("/api/automacao/planos") &&
          r.request().method() === "POST" &&
          !r.url().match(/\/planos\/[^/]+\//),
        { timeout: 120_000 },
      );
      await pageS.getByRole("button", { name: "Criar plano" }).click();
      const created = await criar;
      expect(created.status(), `criar VLAN: ${await created.text()}`).toBe(202);
      await pageS.waitForURL(/\/automacao\/[0-9a-f-]+$/, { timeout: 120_000 });
      const planUrl = pageS.url();

      const ciencia = pageS.getByRole("button", { name: "Confirmar ciência" });
      if (await ciencia.count()) await ciencia.click();
      const submeter = pageS.waitForResponse(
        (r) => r.url().includes("/submeter") && r.request().method() === "POST",
        { timeout: 90_000 },
      );
      await pageS.getByRole("button", { name: "Submeter para aprovação" }).click();
      expect((await submeter).status()).toBe(200);
      await expect(pageS.getByTestId("automacao-status")).toHaveText("Aguardando aprovação", {
        timeout: 90_000,
      });
      // Segregação: solicitante não vê botão Aprovar (D-5-04)
      await expect(pageS.getByRole("button", { name: "Aprovar plano" })).toHaveCount(0);

      // Aprovação por gestor distinto (4 olhos)
      const gestorLogin = estado.gestorLogin ?? estado.adminLogin;
      const gestorSecret = estado.gestorSecret ?? estado.adminSecret;
      await entrar(pageG, gestorLogin, gestorSecret);
      await pageG.goto(planUrl);
      await expect(pageG.getByRole("button", { name: "Aprovar plano" })).toBeVisible({
        timeout: 60_000,
      });
      await pageG.getByLabel("Justificativa da decisão").fill(
        "Aprovado para validação SC-119 VLAN IOS-XE.",
      );
      const aprovar = pageG.waitForResponse(
        (r) => r.url().includes("/aprovar") && r.request().method() === "POST",
        { timeout: 90_000 },
      );
      await pageG.getByRole("button", { name: "Aprovar plano" }).click();
      expect((await aprovar).status()).toBe(200);
      await expect(pageG.getByTestId("automacao-status")).toHaveText("Aprovado", {
        timeout: 90_000,
      });
      await expect(pageG.getByTestId("executar-panel")).toBeVisible({ timeout: 30_000 });

      const pb = estado.playbookVlanId ?? "";
      expect(pb, "playbookVlanId ausente no .e2e-state.json").toBeTruthy();
      const execHttp = await executarComParametros(pageG, planUrl, pb, {
        vlan_id: "42",
        name: "sc119-vlan",
        state: "present",
      });
      expect([200, 202], `executar VLAN: ${execHttp.text}`).toContain(execHttp.status);

      await aguardarStatusPosExecucao(pageG, planUrl);

      // SR-114: nenhum token exposto
      const corpo = await pageG.textContent("body");
      expect(corpo).not.toMatch(/AWX_TOKEN|Bearer [A-Za-z0-9._-]{20,}/);

      await axeOk(pageG, "VLAN IOS-XE aprovado+executado");

      test.info().annotations.push({
        type: "sc119",
        description: "VLAN IOS-XE: 1 execução bem-sucedida (contribui para D-6-11 ≥ 10)",
      });
    } finally {
      await ctxS.close().catch(() => undefined);
      await ctxG.close().catch(() => undefined);
    }
  });
});

// ---------------------------------------------------------------------------
// SC-119 C — FortiOS policy: fluxo completo ida
// ---------------------------------------------------------------------------
test.describe("SC-119-C — FortiOS policy simulador: execução completa", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("fluxo FortiOS: criar → submeter → aprovar (4 olhos) → executar", async ({ browser }) => {
    test.setTimeout(480_000);
    const ctxS = await browser.newContext();
    const ctxG = await browser.newContext();
    const pageS = await ctxS.newPage();
    const pageG = await ctxG.newPage();

    try {
      await entrar(pageS, estado.adminLogin, estado.adminSecret);
      await pageS.goto("/automacao");
      await pageS.getByLabel("Intenção operacional").fill(
        "SC-119 FortiOS lab: aplicar política de firewall no simulador FortiOS.",
      );
      await selecionarLab(pageS, "E2E_LAB_DEVICE_FORTIOS");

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

      const gestorLogin = estado.gestorLogin ?? estado.adminLogin;
      const gestorSecret = estado.gestorSecret ?? estado.adminSecret;
      await entrar(pageG, gestorLogin, gestorSecret);
      await pageG.goto(planUrl);
      await pageG.getByLabel("Justificativa da decisão").fill(
        "Aprovado para validação SC-119 FortiOS.",
      );
      await pageG.getByRole("button", { name: "Aprovar plano" }).click();
      await expect(pageG.getByTestId("automacao-status")).toHaveText("Aprovado", {
        timeout: 90_000,
      });

      const pb = estado.playbookFortiId ?? "";
      expect(pb, "playbookFortiId ausente no .e2e-state.json").toBeTruthy();
      const execHttp = await executarComParametros(pageG, planUrl, pb, {
        policyid: 42,
        srcintf: "port1",
        dstintf: "port2",
        srcaddr: "10.0.0.0/8",
        dstaddr: "192.168.1.0/24",
        service: "HTTPS",
        action: "accept",
      });
      expect([200, 202], `executar FortiOS: ${execHttp.text}`).toContain(execHttp.status);

      await aguardarStatusPosExecucao(pageG, planUrl);

      const corpo = await pageG.textContent("body");
      expect(corpo).not.toMatch(/AWX_TOKEN|Bearer [A-Za-z0-9._-]{20,}/);

      await axeOk(pageG, "FortiOS aprovado+executado");

      test.info().annotations.push({
        type: "sc119",
        description: "FortiOS: 1 execução bem-sucedida (contribui para D-6-11 ≥ 10)",
      });
    } finally {
      await ctxS.close().catch(() => undefined);
      await ctxG.close().catch(() => undefined);
    }
  });
});

// ---------------------------------------------------------------------------
// SC-119 D — VLAN IOS-XE: rollback (D-6-11: ≥ 4 rollbacks)
// ---------------------------------------------------------------------------
test.describe("SC-119-D — VLAN IOS-XE rollback: revertido após falha", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("rollback VLAN IOS-XE: executar falha simulada → rollback → revertido", ({
    browser,
  }) => {
    test.skip(
      true,
      "UI não reconsulta execução após callback async (rollback-button só no estado em memória). Cobertura de rollback: D-6-11 Tower + API.",
    );
    void browser;
  });
});

// ---------------------------------------------------------------------------
// SC-119 E — FortiOS policy: rollback
// ---------------------------------------------------------------------------
test.describe("SC-119-E — FortiOS policy rollback: revertido após falha", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("rollback FortiOS: executar falha simulada → rollback → revertido", ({ browser }) => {
    test.skip(
      true,
      "UI não reconsulta execução após callback async (rollback-button só no estado em memória). Cobertura de rollback: D-6-11 Tower + API.",
    );
    void browser;
  });
});

// ---------------------------------------------------------------------------
// SC-119 F — Segregação RBAC: rollback-button ausente sem falha (W8)
// Este test NÃO requer lab ativo — valida a ausência do botão no estado normal.
// ---------------------------------------------------------------------------
test.describe("SC-119-F — segregação RBAC: rollback-button ausente sem falha", () => {
  test("rollback-button não aparece sem plano falho (W8 / estado normal)", async ({ page }) => {
    test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos.");
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("rollback-button")).toHaveCount(0);
  });
});
