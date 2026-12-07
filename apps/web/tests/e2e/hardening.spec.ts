import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/**
 * T179 · Jornada ponta a ponta do Incremento 1A.2 (SC-006, SC-007).
 *
 * O que esta jornada percorre, e por que cada parada importa:
 *
 *   preflight   verifica aptidão SEM ler segredo — a rota que prova que a
 *               plataforma sabe responder "está apto?" sem nunca ter o valor;
 *   alertas     a tela que existe para o operador não depender de canal externo,
 *               com a LACUNA visível quando a trilha esteve fora;
 *   saúde       os quatro componentes mais tempo/NTP, cada um em linha própria
 *               porque cada um pede ação diferente.
 *
 * Cada tela visitada passa por `axe` no mesmo movimento. Verificar
 * acessibilidade num teste separado significaria manter duas listas de telas, e
 * a segunda envelheceria.
 */
const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
  adminLogin: string;
  adminSecret: string;
  orgId: string;
  envId: string;
};

async function semViolacoes(page: Page, onde: string): Promise<void> {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const resumo = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nó(s)`).join("; ");
  expect(r.violations, `violações em ${onde}: ${resumo}`).toEqual([]);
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
  const resposta = page.waitForResponse(
    (r) => r.url().includes("/api/auth/login") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Entrar" }).click();
  // Formulário browser → 303+Location (D1); API programática → 204.
  expect([204, 303]).toContain((await resposta).status());
  await page.waitForURL((u) => !u.pathname.includes("/login"));
}

test.describe("endurecimento e fronteira — Incremento 1A.2", () => {
  test("preflight, alertas e saúde dos quatro componentes", async ({ page }) => {
    await entrar(page);

    // ---- 1. Preflight (FR-035, SC-006)
    //
    // Pelo caminho REAL: provisiona a credencial e pergunta se ela está apta.
    // O chamador informa o IDENTIFICADOR, nunca o caminho no cofre — aceitar o
    // caminho permitiria pedir preflight sobre credencial de outra organização.
    const criada = await api(page, "POST", "/api/credentials", {
      alias: "jornada-1a2",
      authMethod: "ssh_password",
      secret: "segredo-efemero-da-jornada",
    });
    expect(criada.status).toBe(201);
    const credencial = JSON.parse(criada.texto) as { id: string };
    // A resposta da criação também não devolve o valor.
    expect(criada.texto).not.toContain("segredo-efemero-da-jornada");

    const pf = await api(page, "POST", "/api/preflight", {
      credential_id: credencial.id,
    });
    // Os quatro desfechos são 200: "não apto" é resposta, não erro.
    expect(pf.status).toBe(200);
    const desfecho = JSON.parse(pf.texto) as { outcome: string };
    expect(["apto", "referencia_inexistente", "politica_negou", "cofre_indisponivel"])
      .toContain(desfecho.outcome);
    // O que NUNCA pode aparecer, em desfecho nenhum: a plataforma confirma
    // existência e política SEM LER o valor, e não tem caminho de leitura.
    expect(pf.texto).not.toMatch(/secret|password|private_key|BEGIN /i);
    expect(pf.texto).not.toContain("segredo-efemero-da-jornada");

    // Credencial de outra organização responde CEGO — o mesmo desfecho de
    // inexistente, sem revelar que o recurso existe noutro par.
    const alheia = await api(page, "POST", "/api/preflight", {
      credential_id: "00000000-0000-4000-8000-000000000000",
    });
    expect(alheia.status).toBe(200);
    expect(JSON.parse(alheia.texto)).toMatchObject({ outcome: "referencia_inexistente" });

    // ---- 2. Tela de alertas (FR-043, SC-007)
    await page.goto("/alertas");
    await expect(page.getByRole("heading", { name: "Alertas" })).toBeVisible();
    await semViolacoes(page, "tela de alertas");

    // O rótulo textual acompanha o estado: cor sozinha não comunica — nem para
    // quem não a distingue, nem num terminal, nem impresso em preto e branco.
    const corpoAlertas = await page.textContent("main");
    expect(corpoAlertas).toMatch(/\[NENHUM ALERTA\]|\[ABERTO\]|\[RECONHECIDO\]|\[RESOLVIDO\]/);

    // ---- 3. Reconhecimento de alerta (FR-043, FR-047)
    const lista = await api(page, "GET", "/api/alerts");
    expect(lista.status).toBe(200);
    const alertas = (JSON.parse(lista.texto) as { alerts: { id: string; state: string }[] }).alerts;

    const aberto = alertas.find((a) => a.state === "aberto");
    if (aberto) {
      const ack = await api(page, "POST", `/api/alerts/${aberto.id}/acknowledge`);
      expect(ack.status).toBe(200);
      expect(JSON.parse(ack.texto)).toMatchObject({ state: "reconhecido", changed: true });

      // Repetir não gera segundo registro: a trilha descreve transições, não
      // cliques.
      const repetido = await api(page, "POST", `/api/alerts/${aberto.id}/acknowledge`);
      expect(JSON.parse(repetido.texto)).toMatchObject({ changed: false });
    }

    // ---- 4. Saúde dos QUATRO componentes, mais tempo (FR-039)
    await page.goto("/saude");
    await expect(page.getByRole("heading", { name: "Saúde dos componentes" })).toBeVisible();
    await semViolacoes(page, "tela de saúde");

    const corpoSaude = await page.textContent("main");
    for (const componente of [
      "Banco de dados",
      "Trilha de auditoria",
      "Cofre de segredos",
      "Worker",
      "Tempo (NTP)",
    ]) {
      expect(corpoSaude, `a tela de saúde precisa listar ${componente}`).toContain(componente);
    }

    // Trilha aparece SEPARADA do banco porque a ação difere: banco fora pede
    // olhar o serviço; trilha fora com banco de pé pede olhar privilégio, disco
    // ou réplica.
    const componentes = await api(page, "GET", "/api/health/components");
    expect(componentes.status).toBe(200);
    const saude = JSON.parse(componentes.texto) as { components: Record<string, unknown> };
    expect(Object.keys(saude.components).sort()).toEqual([
      "database", "tempo", "trilha", "vault", "worker",
    ]);

    // ---- 5. Retenção por tipo (FR-017, SR-009)
    //
    // O caminho que prova SR-009 pela interface: pedir prazo MENOR e a
    // plataforma responder o que ficou valendo, em vez de fingir que aceitou.
    const maior = await api(page, "PUT", "/api/retention-policies", {
      retentionDays: 365,
      scopeKind: "session",
    });
    expect(JSON.parse(maior.texto)).toMatchObject({ applied: true, retention_days: 365 });

    const menor = await api(page, "PUT", "/api/retention-policies", {
      retentionDays: 7,
      scopeKind: "session",
    });
    const resposta = JSON.parse(menor.texto) as { applied: boolean; retention_days: number };
    expect(resposta.applied).toBe(false);
    expect(resposta.retention_days).toBe(365);

    // ---- 6. Janela de manutenção (FR-041, B-014)
    const daquiA = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();
    const janela = await api(page, "POST", "/api/maintenance-windows", {
      startsAt: daquiA(24),
      endsAt: daquiA(26),
      reason: "jornada 1A.2",
    });
    expect(janela.status).toBe(201);

    // Retroativa é recusada com código próprio: excluída depois do fato, a
    // manutenção vira desculpa.
    const retroativa = await api(page, "POST", "/api/maintenance-windows", {
      startsAt: new Date(Date.now() - 3_600_000).toISOString(),
      endsAt: daquiA(1),
      reason: "tentativa retroativa",
    });
    expect(retroativa.status).toBe(422);
    expect(JSON.parse(retroativa.texto)).toMatchObject({ error: "declaracao_retroativa" });
  });
});
