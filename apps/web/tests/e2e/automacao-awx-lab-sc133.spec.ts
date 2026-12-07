import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * SC-133 / T1240 — E2E laboratório AWX Real: RouterOS bridge-VLAN no simulador
 * (`sim-routeros-vlan`) — ida + auditoria sanitizada + rollback catalogado (quando possível).
 *
 * Skip condicional se:
 * - `.e2e-state.json` ausente (prepare/seed SC-133 não rodou), ou
 * - `NETOPS_AWX_LAB_E2E=1` não definido (lab/Compose não montados).
 *
 * Nunca aponta a hardware real (RB5009) nem publica portas de gestão no host.
 *
 * Vars de ambiente opcionais na VM:
 *   E2E_LAB_DEVICE_ROUTEROS — UUID/id do dispositivo simulador RouterOS no seed.
 *
 * Estado esperado em `.e2e-state.json` (escrito por `awx-sc133-e2e.sh`):
 *   adminLogin, adminSecret, gestorLogin, gestorSecret, playbookRouterOsId
 */

const statePath = join(import.meta.dirname, ".e2e-state.json");
const labAtivo = process.env["NETOPS_AWX_LAB_E2E"] === "1" && existsSync(statePath);

const estado = labAtivo
  ? (JSON.parse(readFileSync(statePath, "utf8")) as {
      adminLogin: string;
      adminSecret: string;
      gestorLogin?: string;
      gestorSecret?: string;
      playbookRouterOsId?: string;
    })
  : {
      adminLogin: "",
      adminSecret: "",
      gestorLogin: "",
      gestorSecret: "",
      playbookRouterOsId: "",
    };

/** Pós-callback a UI pode já estar em Executado; em_execucao é transitório. */
const STATUS_POS_EXEC = /em execução|executado|sucesso/i;

/** Segredos / artefatos de injeção que nunca podem aparecer no DOM. */
const VAZAMENTO_SEGREDO =
  /AWX_TOKEN|AWX_BASE_URL|Bearer [A-Za-z0-9._-]{20,}|credential_injection/i;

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
    // Contraste AA global do shell é backlog UX; SC-133 valida estrutura + badge.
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

type ExecutionListItem = {
  id: string;
  plan_id?: string;
  status: string;
};

/**
 * Lista execuções via API (cookies da sessão). Preferência: plan_id do plano
 * corrente; se o filtro não existir no contrato, filtra no cliente.
 */
async function listarExecucoesDoPlano(
  page: Page,
  planId: string,
): Promise<ExecutionListItem[]> {
  return page.evaluate(async (pid) => {
    const r = await fetch("/api/automacao/execucoes?page=1", { cache: "no-store" });
    if (!r.ok) return [];
    const data = (await r.json()) as { items?: ExecutionListItem[] };
    const items = data.items ?? [];
    return items.filter((e) => !e.plan_id || e.plan_id === pid);
  }, planId);
}

async function tentarRollbackApi(
  page: Page,
  executionId: string,
  reason: string,
): Promise<{ status: number; text: string }> {
  return page.evaluate(
    async ({ id, motivo }) => {
      const r = await fetch(`/api/automacao/execucoes/${id}/rollback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: motivo }),
      });
      return { status: r.status, text: await r.text() };
    },
    { id: executionId, motivo: reason },
  );
}

// ---------------------------------------------------------------------------
// SC-133 A — Saúde AWX + axe (espelha SC-119-A)
// ---------------------------------------------------------------------------
test.describe("SC-133-A — shell Automação: badge de saúde AWX + axe", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("shell Automação mostra saúde AWX e passa axe", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("awx-saude-badge")).toBeVisible({ timeout: 30_000 });
    const badgeTexto = await page.getByTestId("awx-saude-badge").textContent();
    expect(["Saudável", "Indisponível", "Aguardando sonda"].some((s) => badgeTexto?.includes(s))).toBe(
      true,
    );
    const corpo = await page.textContent("body");
    expect(corpo).not.toMatch(VAZAMENTO_SEGREDO);
    await axeOk(page, "automacao+saude SC-133");
  });
});

// ---------------------------------------------------------------------------
// SC-133 B — RouterOS VLAN simulador: fluxo completo ida (4 olhos + AWX)
// ---------------------------------------------------------------------------
test.describe("SC-133-B — RouterOS VLAN simulador: execução completa", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("fluxo RouterOS VLAN: criar → submeter → aprovar (4 olhos) → executar", async ({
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
      await pageS.getByLabel("Intenção operacional").fill(
        "SC-133: Criar vlan 3001 na bridge bridge-lab tagged ether2 nome lab-vlan-3001",
      );
      await selecionarLab(pageS, "E2E_LAB_DEVICE_ROUTEROS");

      const criar = pageS.waitForResponse(
        (r) =>
          r.url().includes("/api/automacao/planos") &&
          r.request().method() === "POST" &&
          !r.url().match(/\/planos\/[^/]+\//),
        { timeout: 120_000 },
      );
      await pageS.getByRole("button", { name: "Criar plano" }).click();
      const created = await criar;
      expect(created.status(), `criar RouterOS VLAN: ${await created.text()}`).toBe(202);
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
        "Aprovado para validação SC-133 RouterOS VLAN simulador.",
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

      const pb = estado.playbookRouterOsId ?? "";
      expect(pb, "playbookRouterOsId ausente no .e2e-state.json").toBeTruthy();
      const execHttp = await executarComParametros(pageG, planUrl, pb, {
        vlan_id: 3001,
        bridge: "bridge-lab",
        tagged: ["ether2"],
        untagged: [],
        name: "lab-vlan-3001",
        state: "present",
      });
      expect([200, 202], `executar RouterOS VLAN: ${execHttp.text}`).toContain(execHttp.status);

      await aguardarStatusPosExecucao(pageG, planUrl);

      const corpo = await pageG.textContent("body");
      expect(corpo).not.toMatch(VAZAMENTO_SEGREDO);

      await axeOk(pageG, "RouterOS VLAN aprovado+executado");

      test.info().annotations.push({
        type: "sc133",
        description: "RouterOS VLAN simulador: 1 execução de ida bem-sucedida (E-01 / T1240)",
      });
    } finally {
      await ctxS.close().catch(() => undefined);
      await ctxG.close().catch(() => undefined);
    }
  });
});

// ---------------------------------------------------------------------------
// SC-133 C — Auditoria sanitizada (sem token / credential_injection)
// ---------------------------------------------------------------------------
test.describe("SC-133-C — auditoria sanitizada pós-automação", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("trilha de auditoria carrega sem vazamento de segredo", async ({ page }) => {
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/auditoria");
    await expect(page.getByRole("heading", { name: "Trilha de auditoria" })).toBeVisible({
      timeout: 60_000,
    });

    const corpo = await page.textContent("body");
    expect(corpo).not.toMatch(VAZAMENTO_SEGREDO);

    // Preferência: eventos automation.* visíveis se o filtro por ação funcionar.
    // Se o filtro estiver vazio / hard (sem eventos recentes no escopo), a página
    // carregada + ausência de vazamento já satisfaz o critério soft de SC-133-C.
    await page.goto("/auditoria?action=automation.plan.created");
    await expect(page.getByRole("heading", { name: "Trilha de auditoria" })).toBeVisible();
    const filtrado = await page.textContent("body");
    expect(filtrado).not.toMatch(VAZAMENTO_SEGREDO);
    const celulasAutomation = page.getByRole("cell", { name: /^automation\./ });
    if ((await celulasAutomation.count()) > 0) {
      await expect(celulasAutomation.first()).toBeVisible();
    } else {
      test.info().annotations.push({
        type: "sc133",
        description:
          "Filtro automation.plan.created sem células visíveis neste escopo; página + no-secret OK",
      });
    }

    await axeOk(page, "auditoria SC-133");
  });
});

// ---------------------------------------------------------------------------
// SC-133 D — Rollback catalogado via API quando estado permitir
// POST /api/automacao/execucoes/{id}/rollback só aceita pos_checagem_falhou.
// Sem falha pós-check, anota cobertura E-02 via Tower (awx-sc133-e2e.sh).
// ---------------------------------------------------------------------------
test.describe("SC-133-D — rollback catalogado via API (quando possível)", () => {
  test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos (VM + Compose lab)");

  test("rollback API se houver execução em pos_checagem_falhou; senão anota E-02 Tower", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    await entrar(page, estado.adminLogin, estado.adminSecret);

    // Estado normal: botão de rollback ausente na lista (espelha SC-119-F / W8).
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("rollback-button")).toHaveCount(0);

    // Localizar execução elegível via GET /api/automacao/execucoes (sem filtro
    // por plan_id no contrato — filtra no cliente quando plan_id vier no item).
    const listaHttp = await page.evaluate(async () => {
      const r = await fetch("/api/automacao/execucoes?page=1", { cache: "no-store" });
      return r.status;
    });
    expect(listaHttp, `GET /api/automacao/execucoes: ${listaHttp}`).toBe(200);

    // Se houver link de plano na lista, restringe ao plan_id do detalhe.
    let falhou: ExecutionListItem | undefined;
    const primeiroLink = page.locator('a[href^="/automacao/"]').first();
    if ((await primeiroLink.count()) > 0) {
      await primeiroLink.click();
      await expect(page.getByTestId("rollback-button")).toHaveCount(0);
      const planId = page.url().split("/").pop() ?? "";
      const doPlano = planId ? await listarExecucoesDoPlano(page, planId) : [];
      falhou = doPlano.find((e) => e.status === "pos_checagem_falhou");
    }

    if (!falhou) {
      const todas = await page.evaluate(async () => {
        const r = await fetch("/api/automacao/execucoes?page=1", { cache: "no-store" });
        if (!r.ok) return [] as ExecutionListItem[];
        const data = (await r.json()) as { items?: ExecutionListItem[] };
        return data.items ?? [];
      });
      falhou = todas.find((e) => e.status === "pos_checagem_falhou");
    }

    if (falhou) {
      const rb = await tentarRollbackApi(
        page,
        falhou.id,
        "Rollback catalogado SC-133 (pos_checagem_falhou).",
      );
      expect(rb.status, `rollback API: ${rb.text}`).toBe(202);
      test.info().annotations.push({
        type: "sc133",
        description: `E-02: rollback API 202 sobre execução ${falhou.id} (pos_checagem_falhou)`,
      });
    } else {
      // Soft path: ida bem-sucedida não deixa pos_checagem_falhou; UI também não
      // reconsulta execução após callback (mesmo gap de SC-119-D/E).
      // Cobertura E-02 Tower cataloged rollback: awx-sc133-e2e.sh (launch JT rollback).
      test.info().annotations.push({
        type: "sc133",
        description:
          "E-02 Tower cataloged rollback coberto por awx-sc133-e2e.sh (launch lab-routeros-vlan-rollback); UI/API sem execução em pos_checagem_falhou neste ciclo de ida",
      });
    }
  });
});

// ---------------------------------------------------------------------------
// SC-133 E — Segregação RBAC: rollback-button ausente sem falha
// ---------------------------------------------------------------------------
test.describe("SC-133-E — segregação RBAC: rollback-button ausente sem falha", () => {
  test("rollback-button não aparece na lista Automação sem plano falho", async ({ page }) => {
    test.skip(!labAtivo, "NETOPS_AWX_LAB_E2E=1 + .e2e-state.json exigidos.");
    await entrar(page, estado.adminLogin, estado.adminSecret);
    await page.goto("/automacao");
    await expect(page.getByRole("heading", { name: "Automação governada" })).toBeVisible();
    await expect(page.getByTestId("rollback-button")).toHaveCount(0);
  });
});
