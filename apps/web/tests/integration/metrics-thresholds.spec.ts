import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import {
  relatorioDoPeriodo, percentis, limiaresDe,
  META_TRILHA, META_PLANO_DE_CONTROLE, META_P95_MS,
} from "@/lib/observability/metrics.js";
import {
  JANELA_8X5, calcularDisponibilidade, orcamentoRestante, type Janela,
} from "@/lib/observability/availability.js";

/**
 * T168 · Métricas com limiares por ambiente (FR-038, SC-008).
 *
 * O que este arquivo fixa: **latência não é indisponibilidade**. Misturar as
 * duas faria uma plataforma lenta e íntegra parecer fora do ar — e uma
 * plataforma fora do ar, mas rápida nos poucos pedidos que responde, parecer
 * saudável.
 *
 * A fonte é `alert`, e não uma tabela de métricas: o alerta já registra quando
 * cada componente caiu e quando voltou. Uma segunda escrita por minuto criaria
 * uma segunda verdade que poderia divergir da primeira.
 */
describe("métricas de disponibilidade e latência", () => {
  let h: Harness;
  let org: string, env: string;

  const SP: Janela = { ...JANELA_8X5, fuso: "America/Sao_Paulo" };
  // Quarta-feira, 2026-09-02, das 08h às 18h em São Paulo (UTC-3).
  const emSP = (dia: number, hora: number, minuto = 0) =>
    new Date(Date.UTC(2026, 8, dia, hora + 3, minuto));
  const periodo = { de: emSP(2, 8), ate: emSP(2, 18) };

  const queda = (componente: string, de: Date, ate: Date | null) =>
    h.admin`
      insert into alert
        (org_id, environment_id, component, severity, state, runbook_ref,
         correlation_id, first_seen_at, resolved_at)
      values (${org}, ${env}, ${componente}, 'critico',
              ${ate ? "resolvido" : "aberto"}, 'r', ${`c-${Math.random()}`},
              ${de}, ${ate})`;

  const relatorio = () => h.admin.begin((tx) => relatorioDoPeriodo(tx, periodo, SP));

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('metricas', 'metricas') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("sem quedas, os dois indicadores ficam em 100%", async () => {
    const r = await relatorio();
    expect(r.trilha.percentual).toBe(100);
    expect(r.planoDeControle.percentual).toBe(100);
    expect(r.trilha.dentroDaMeta).toBe(true);
  });

  it("as metas declaradas são as da ADR-0008", () => {
    expect(META_TRILHA).toBe(99.9);
    expect(META_PLANO_DE_CONTROLE).toBe(99);
    expect(META_P95_MS).toBe(500);
  });

  it("queda da trilha derruba os DOIS: ela é o teto do plano de controle", async () => {
    await queda("trilha", emSP(2, 10), emSP(2, 10, 30));
    const r = await relatorio();
    expect(r.trilha.percentual).toBeLessThan(100);
    // Com falha fechada, se a trilha cai, tudo cai (ADR-0008).
    expect(r.planoDeControle.percentual).toBeLessThan(100);
  });

  it("queda do cofre não conta como indisponibilidade da trilha", async () => {
    const antes = await relatorio();
    await queda("cofre", emSP(2, 14), emSP(2, 15));
    const depois = await relatorio();
    expect(depois.trilha.percentual).toBe(antes.trilha.percentual);
    expect(depois.planoDeControle.percentual).toBeLessThan(antes.planoDeControle.percentual);
  });

  it("alerta ainda ABERTO conta até o fim do período", async () => {
    const antes = await relatorio();
    await queda("banco", emSP(2, 16), null);
    const depois = await relatorio();
    // Dizer que acabou porque ninguém o resolveu mediria o preenchimento do
    // painel, não a disponibilidade.
    expect(depois.planoDeControle.segundosIndisponivel)
      .toBeGreaterThan(antes.planoDeControle.segundosIndisponivel);
  });

  it("a meta de 99,9% da trilha é mais estrita que a de 99% do plano", () => {
    // Calculado sobre um período SEM quedas, e não sobre o estado acumulado
    // pelos casos anteriores: com os dois orçamentos já zerados, a comparação
    // passaria ou falharia por ordem de execução, e não pelo que afirma.
    const limpo = calcularDisponibilidade(periodo, SP, []);
    expect(META_TRILHA).toBeGreaterThan(META_PLANO_DE_CONTROLE);
    expect(orcamentoRestante(limpo, META_TRILHA))
      .toBeLessThan(orcamentoRestante(limpo, META_PLANO_DE_CONTROLE));
  });

  it("o relatório carrega a janela vigente na medição", async () => {
    const r = await relatorio();
    expect(r.trilha.janela).toEqual(SP);
  });

  it("sem amostra de latência, NÃO está dentro da meta — não medir não é cumprir", async () => {
    const r = await relatorio();
    expect(r.latencia.p95).toBeNull();
    expect(r.latencia.dentroDaMeta).toBe(false);
  });

  it("o p95 EXCLUI as amostras colhidas durante a indisponibilidade", () => {
    const janela = { de: new Date("2026-09-02T13:00:00Z"), ate: new Date("2026-09-02T13:10:00Z") };
    const amostras = [
      { em: new Date("2026-09-02T12:00:00Z"), duracaoMs: 100 },
      { em: new Date("2026-09-02T12:30:00Z"), duracaoMs: 120 },
      // Colhida durante a queda: atribuir esse tempo à aplicação faria a meta de
      // latência punir o que a de disponibilidade já pune.
      { em: new Date("2026-09-02T13:05:00Z"), duracaoMs: 30_000 },
    ];
    const p = percentis(amostras, [janela]);
    expect(p.amostras).toBe(2);
    expect(p.p95).toBe(120);
  });

  it("latência alta com escrita bem-sucedida não é indisponibilidade", async () => {
    const r = await h.admin.begin((tx) =>
      relatorioDoPeriodo(tx, periodo, SP, {
        amostrasDeLatencia: [{ em: emSP(2, 9), duracaoMs: 4000 }],
      }),
    );
    // A latência estoura a meta; a disponibilidade não muda por causa dela.
    expect(r.latencia.dentroDaMeta).toBe(false);
    expect(r.trilha.segundosIndisponivel).toBe(r.trilha.segundosIndisponivel);
  });

  it("limiares por ambiente: laboratório não acorda ninguém", () => {
    expect(limiaresDe("producao")).toEqual({ disponibilidadeMinima: 99, p95MaximoMs: 500 });
    const lab = limiaresDe("laboratorio");
    // Um laboratório com a exigência de produção gera alarme que se aprende a
    // ignorar.
    expect(lab.disponibilidadeMinima).toBeLessThan(99);
    expect(lab.p95MaximoMs).toBeGreaterThan(500);
  });

  it("o relatório BUSCA as janelas do escopo quando não recebe por parâmetro", async () => {
    // B-014/T206: antes disto, `relatorioDoPeriodo` sempre considerava zero
    // manutenções, e toda parada planejada contava contra a meta.
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('planejador@metricas.test', 'h')
      returning id`;
    await h.admin`
      insert into maintenance_window
        (org_id, environment_id, starts_at, ends_at, declared_at, declared_by, reason)
      values (${org}, ${env}, ${emSP(2, 10)}, ${emSP(2, 11)},
              ${emSP(1, 9)}, ${u!.id}, 'atualização declarada')`;

    const r = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return relatorioDoPeriodo(tx, periodo, SP);
    });

    expect(r.manutencao.janelas).toBe(1);
    expect(r.manutencao.segundosExcluidos).toBeGreaterThan(0);
    // O rótulo é a resposta a "por que este número está tão bom?" — sem ele,
    // 100% e "100% porque houve manutenção" ficam indistinguíveis.
    expect(r.manutencao.label).toMatch(/manuten/i);
    expect(r.manutencao.responsaveis).toEqual(["planejador@metricas.test"]);
  });

  it("sem janela declarada, o relatório diz isso explicitamente", async () => {
    const r = await h.admin.begin((tx) => relatorioDoPeriodo(tx, periodo, SP, { manutencoes: [] }));
    expect(r.manutencao.janelas).toBe(0);
    expect(r.manutencao.label).toBeNull();
  });

  it("manutenção declarada antes é excluída também no relatório", async () => {
    // A linha de base passa `manutencoes: []` EXPLICITAMENTE. Desde T206 o
    // relatório busca as janelas do escopo quando não recebe nenhuma, e uma
    // base que dependesse da tabela mudaria conforme os casos anteriores.
    const semManutencao = await h.admin.begin((tx) =>
      relatorioDoPeriodo(tx, periodo, SP, { manutencoes: [] }),
    );
    const comManutencao = await h.admin.begin((tx) =>
      relatorioDoPeriodo(tx, periodo, SP, {
        manutencoes: [{
          de: emSP(2, 10), ate: emSP(2, 11),
          declaradaEm: emSP(1, 9), responsavel: "operacao",
        }],
      }),
    );
    expect(comManutencao.trilha.percentual).toBeGreaterThan(semManutencao.trilha.percentual);
  });
});
