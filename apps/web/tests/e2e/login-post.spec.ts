import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
};

async function axeOk(page: import("@playwright/test").Page, onde: string) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(r.violations, `${onde}: ${r.violations.map((v) => v.id).join(",")}`).toEqual([]);
}

test.describe("Inc 4.1 pós-login (B-005)", () => {
  /**
   * Sucesso com formulário client (fetch + preventDefault + redirect:manual).
   * Falhas UX (mensagem genérica / sem cookie) estão em `login-ux-falha.spec.ts`.
   */
  test("formulário do navegador recebe 303 e chega ao destino", async ({ page }) => {
    await page.goto("/login");
    await axeOk(page, "login");
    await page.getByLabel("Identificador").fill(estado.adminLogin);
    await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);

    const loginResp = page.waitForResponse(
      (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Entrar" }).click();
    const res = await loginResp;
    // Browser client (`X-NetOps-Client: browser`) → 303 + Location (D1).
    expect(res.status()).toBe(303);
    const loc = res.headers()["location"] ?? "";
    expect(["/painel", "/escopo", "/sem-escopo"]).toContain(loc);

    // O form faz window.location.assign(Location); URL final ≠ /api/auth/login.
    await page.waitForURL(new RegExp(`${loc.replace("/", "\\/")}`), { timeout: 15_000 });
    expect(page.url()).not.toContain("/api/auth/login");
    await axeOk(page, `destino ${loc}`);
  });

  test("API programática: 204 sem Location", async ({ request }) => {
    const r = await request.post("/api/auth/login", {
      data: { login: estado.adminLogin, password: estado.adminSecret },
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "X-NetOps-Client": "api",
      },
    });
    expect(r.status()).toBe(204);
    expect(r.headers()["location"]).toBeUndefined();
    const setCookie = r.headers()["set-cookie"] ?? "";
    expect(setCookie).toMatch(/netops_session=/);
  });
});
