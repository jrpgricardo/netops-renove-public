import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/**
 * T063 · Jornada ponta a ponta do vertical slice (SC-001, SC-002, SC-005).
 * T065 · Acessibilidade das telas administrativas (FR-036, Princípio VII).
 *
 * A jornada percorre o que o incremento promete: entrar, criar ambiente,
 * atribuir perfil, provisionar credencial e ver os eventos correspondentes na
 * trilha. Cada tela visitada passa por `axe` no mesmo movimento — verificar
 * acessibilidade num teste separado significaria manter duas listas de telas,
 * e a segunda envelheceria.
 *
 * **Ponto de partida**: organização e primeiro administrador já provisionados,
 * como manda FR-001 — no MVP on-premises isso é ato administrativo sob o papel
 * `owner`, fora da interface. `prepare.ts` reproduz esse estado inicial. A
 * criação de organização por interface ou API não pertence a este incremento.
 *
 * SC-001 dá 10 minutos para a jornada a partir desse estado. A medição fica no final, como
 * informação: o limite existe para o operador humano, e o navegador é mais
 * rápido que ele — se estourar aqui, algo está muito errado.
 */
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
  orgId: string;
  envId: string;
};

/**
 * Chamada de API com a sessão DO NAVEGADOR.
 *
 * `page.request` mantém armazenamento de cookies próprio e não enxerga o
 * `netops_session` que o login gravou na página — as chamadas iriam sem
 * sessão e voltariam 401. Executar o `fetch` dentro da página resolve, e de
 * quebra é o que um cliente real faria.
 */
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

/** Nenhuma violação de acessibilidade na tela atual. */
async function semViolacoes(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const resumo = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nó(s)`).join("; ");
  expect(r.violations, `violações em ${onde}: ${resumo}`).toEqual([]);
}

/**
 * Autentica pelo formulário real. Inc 4.1: navegador recebe 303 + Location.
 * O follow do Playwright aplica o redirect; cookie httpOnly permanece.
 */
async function entrar(page: Page, request: APIRequestContext): Promise<void> {
  await page.goto("/login");
  await semViolacoes(page, "tela de login");

  await expect(page.getByRole("heading", { name: "NetworkAI", level: 1 })).toBeVisible();
  await page.getByLabel("Identificador").fill(estado.adminLogin);
  await page.getByLabel("Segredo de acesso").fill(estado.adminSecret);

  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  const res = await resposta;
  expect([303, 204]).toContain(res.status());
  if (res.status() === 303) {
    const loc = res.headers()["location"] ?? "";
    expect(loc.length).toBeGreaterThan(0);
  }

  await page.waitForURL(/\/(ambientes|escopo|sem-escopo)/, { timeout: 15_000 }).catch(() => {
    /* se o follow não ocorreu (ex. 204 legado), o teste navega abaixo */
  });

  const cookies = await page.context().cookies();
  const sessao = cookies.find((c) => c.name === "netops_session");
  expect(sessao, "o login não emitiu cookie de sessão").toBeTruthy();
  expect(sessao!.httpOnly, "cookie de sessão precisa ser httpOnly").toBe(true);
  void request;
}

test.describe("vertical slice do Incremento 1A.1", () => {
  test("jornada completa: entrar, administrar, provisionar e auditar", async ({
    page,
    request,
  }) => {
    const inicio = Date.now();

    // ---- 1. Entrar (FR-005, FR-006)
    await entrar(page, request);

    // ---- 2. Ambientes: a tela mostra o que a RLS permite ver (SC-005)
    await page.goto("/ambientes");
    await expect(page.getByRole("heading", { name: "Ambientes" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "producao" }).first()).toBeVisible();
    await semViolacoes(page, "tela de ambientes");

    // Criar ambiente pela API, com a sessão do navegador — a tela do 1A.1 é de
    // leitura, e inventar um formulário aqui seria implementar tarefa futura.
    const criado = await api(page, "POST", "/api/environments", {
      name: "Laboratorio",
      slug: "laboratorio",
      kind: "laboratorio",
    });
    expect(criado.status).toBe(201);

    await page.reload();
    await expect(page.getByRole("cell", { name: "laboratorio" }).first()).toBeVisible();

    // ---- 3. Usuário e perfil por ambiente (FR-008)
    const novoUsuario = await api(page, "POST", "/api/users", {
      login: "engenheiro@renove.test",
      password: "segredo-do-engenheiro-1",
      role: "engenheiro",
    });
    expect(novoUsuario.status).toBe(201);

    await page.goto("/usuarios");
    await expect(page.getByRole("heading", { name: "Usuários e perfis" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "engenheiro@renove.test" })).toBeVisible();
    await semViolacoes(page, "tela de usuários");

    // ---- 4. Provisionar credencial (FR-022, FR-023, FR-024)
    const SEGREDO = `e2e-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    const credencial = await api(page, "POST", "/api/credentials", {
      alias: "borda-piloto",
      authMethod: "api_token",
      secret: SEGREDO,
    });
    expect(credencial.status).toBe(201);
    expect(credencial.texto, "a criação ecoou o segredo").not.toContain(SEGREDO);

    await page.goto("/credenciais");
    await expect(page.getByRole("heading", { name: "Credenciais" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "borda-piloto" })).toBeVisible();
    // A versão é verificada NA LINHA da credencial desta jornada. `getByText("v1")`
    // solto casava com qualquer credencial da organização — e passou a casar com
    // mais de uma quando a jornada do 1A.2 (T179) passou a provisionar a sua,
    // no mesmo tenant preparado. A asserção ficou mais precisa, não mais frouxa.
    await expect(
      page.getByRole("row", { name: /borda-piloto/ }).getByText("v1"),
    ).toBeVisible();
    // SC-004: o valor não aparece em tela nenhuma.
    expect(await page.content(), "o segredo apareceu na tela").not.toContain(SEGREDO);
    await semViolacoes(page, "tela de credenciais");

    // ---- 5. A trilha mostra os eventos correspondentes (SC-002)
    await page.goto("/auditoria");
    await expect(page.getByRole("heading", { name: "Trilha de auditoria" })).toBeVisible();
    for (const acao of ["auth.login", "environment.create", "user.create", "credential.create"]) {
      await expect(
        page.getByRole("cell", { name: acao, exact: true }).first(),
        `${acao} não apareceu na trilha`,
      ).toBeVisible();
    }
    expect(await page.content(), "o segredo apareceu na trilha").not.toContain(SEGREDO);
    await semViolacoes(page, "tela de auditoria");

    // Filtro persistente na URL: o recorte sobrevive a recarga e a link enviado.
    await page.goto("/auditoria?action=credential.create");
    await expect(page.getByRole("cell", { name: "credential.create" }).first()).toBeVisible();
    await expect(page.getByRole("cell", { name: "auth.login", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("cell", { name: "credential.create" }).first()).toBeVisible();

    // ---- 6. Saúde dos componentes (FR-036) e conectores (FR-044)
    await page.goto("/saude");
    await expect(page.getByRole("heading", { name: "Saúde dos componentes" })).toBeVisible();
    // T337 · A seção de conectores vive na MESMA tela dos componentes da
    // plataforma, porque durante um incidente ninguém abre duas telas para
    // descobrir de que lado está o problema.
    await expect(page.getByRole("heading", { name: "Conectores do cliente" })).toBeVisible();
    await semViolacoes(page, "tela de saúde com conectores");

    // ---- 7. Tela de conectores (FR-044, Princípio VII)
    await page.goto("/conectores");
    await expect(page.getByRole("heading", { name: "Conectores", exact: true })).toBeVisible();
    // Sem conector nesta jornada — a tela diz isso. Specs anteriores no mesmo
    // tenant de prepare podem deixar resíduo; aí basta não vazar segredo.
    const vazio = page.getByText("[NENHUM CONECTOR REGISTRADO NESTE AMBIENTE]");
    if ((await vazio.count()) > 0) {
      await expect(vazio).toBeVisible();
    } else {
      const html = await page.content();
      for (const proibido of ["vault_path", "Token ", "Bearer ", "BEGIN PRIVATE KEY"]) {
        expect(html, `conectores com resíduo de suíte expôs ${proibido}`).not.toContain(proibido);
      }
    }
    await semViolacoes(page, "tela de conectores");

    const minutos = (Date.now() - inicio) / 60_000;
    expect(minutos, `a jornada levou ${minutos.toFixed(1)} min (SC-001 dá 10)`).toBeLessThan(10);
  });

  test("a tela de conectores não expõe valor de credencial", async ({ page, request }) => {
    // T337 · A tela mostra endereço, estado e erro sanitizado. O valor da
    // credencial não tem caminho até aqui — e o teste olha o HTML servido, não
    // o componente, porque é o HTML que chega ao navegador de quem abre a tela.
    await entrar(page, request);
    await page.goto("/conectores");
    const html = await page.content();
    for (const proibido of ["vault_path", "secret", "Token ", "Bearer ", "BEGIN PRIVATE KEY"]) {
      expect(html, `a tela de conectores expôs ${proibido}`).not.toContain(proibido);
    }
    await semViolacoes(page, "tela de conectores sem segredo");
  });

  test("a saúde pública é rasa e não exige sessão", async ({ request }) => {
    const r = await request.get("/api/health");
    expect(r.status()).toBe(200);
    const corpo = await r.text();
    expect(JSON.parse(corpo)).toEqual({ status: "vivo" });
    expect(corpo).not.toMatch(/database|vault|cofre/i);
  });

  test("sem sessão, as telas administrativas recusam em vez de mostrar vazio", async ({ page }) => {
    // Contexto novo, sem cookie: a distinção entre "não há dado" e "você não
    // está autenticado" é o que impede o operador de investigar a coisa errada.
    for (const rota of [
      "/ambientes", "/usuarios", "/credenciais", "/auditoria", "/saude", "/conectores",
    ]) {
      await page.goto(rota);
      await expect(page.getByText("[SESSÃO ENCERRADA]"), `${rota} não recusou`).toBeVisible();
    }
    await semViolacoes(page, "tela de sessão encerrada");
  });
});
