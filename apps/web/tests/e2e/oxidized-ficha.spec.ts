import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const estado = JSON.parse(readFileSync(join(import.meta.dirname, ".e2e-state.json"), "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

const SEGREDO = "NetopsSegredoTeste-9f3a";
const OID_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OID_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

async function api(page: Page, metodo: string, rota: string, corpo?: unknown) {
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

test("ficha Oxidized: sem vínculo, versões, diff e comparação parcial", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Identificador").fill(estado.adminLogin);
  await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((u) => !u.pathname.includes("/login"));

  // Prefixo próprio: 10.98.0.0/24 já é usado em dispositivos.spec e a suíte
  // é sequencial no mesmo banco — insert duplicado estoura 500 no PG.
  const allow = await api(page, "POST", "/api/authorized-destinations", {
    kind: "prefix",
    value: "10.97.0.0/24",
  });
  expect(allow.status).toBe(201);

  const cred = await api(page, "POST", "/api/credentials", {
    alias: "oxidized-e2e",
    authMethod: "api_token",
    secret: `token-efemero-${Date.now()}`,
  });
  expect(cred.status).toBe(201);
  const credId = (JSON.parse(cred.texto) as { id: string }).id;

  const con = await api(page, "POST", "/api/connectors", {
    kind: "oxidized",
    baseUrl: "https://oxidized.e2e.test",
    credentialId: credId,
  });
  expect(con.status).toBe(201);

  const dev = await api(page, "POST", "/api/devices", {
    name: "Switch Oxidized",
    managementAddress: "10.97.0.20",
    managementPort: 22,
    vendorId: "cisco",
    platformId: "ios-xe",
  });
  expect(dev.status).toBe(201);

  await page.goto("/dispositivos");
  const card = page.getByRole("listitem").filter({ hasText: "Switch Oxidized — 10.97.0.20:22" });
  const backup = card.getByRole("region", { name: "Backup Oxidized" });
  await backup.getByRole("button", { name: "Ver vínculo" }).click();
  await expect(backup.getByText("Nenhum nó Oxidized vinculado. Isso não significa ausência de backup.")).toBeVisible();

  await backup.getByLabel("Nó").fill("sw-core");
  const salvar = page.waitForResponse(
    (r) => r.url().includes("/oxidized-node") && r.request().method() === "PUT",
  );
  await backup.getByRole("button", { name: "Salvar vínculo" }).click();
  expect((await salvar).status()).toBe(200);

  await page.route("**/oxidized-node/leitura", async (route) => {
    const pedido = route.request().postDataJSON() as { oidA?: string | null };
    const comparando = Boolean(pedido.oidA);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        state: "disponivel",
        status: "success",
        time: "2026-10-01 12:00:00 UTC",
        history: "disponivel",
        versions: [
          { oid: OID_A, date: "2026-10-01 12:00:00 UTC" },
          { oid: OID_B, date: "2026-10-02 12:00:00 UTC" },
        ],
        added: comparando ? ["ntp server 10.0.0.1", "password ***"] : [],
        removed: comparando
          ? ["description antiga", "[linha sensível omitida]", "[bloco privado omitido]"]
          : [],
        maskingIncomplete: comparando,
        sanitizedError: null,
      }),
    });
  });

  await backup.getByRole("button", { name: "Consultar status e versões" }).click();
  await expect(backup.getByText("Sucesso na última coleta")).toBeVisible();
  await backup.getByLabel("Versão A").selectOption(OID_A);
  await backup.getByLabel("Versão B").selectOption(OID_B);
  await backup.getByRole("button", { name: "Comparar" }).click();

  await expect(backup.getByText("ntp server 10.0.0.1")).toBeVisible();
  await expect(backup.getByText("description antiga")).toBeVisible();
  await expect(backup.getByRole("status")).toContainText("Comparação parcial");
  await expect(backup.getByRole("status")).toContainText("não significa que as configurações sejam idênticas");
  await expect(backup.getByText("[linha sensível omitida]")).toHaveCount(0);
  await expect(backup.getByText("[bloco privado omitido]")).toHaveCount(0);
  await expect(backup.getByText("password ***")).toBeVisible();
  expect(await page.content()).not.toContain(SEGREDO);
});
