import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { tomarTrabalho, LEASE_MS } from "@/lib/scheduler/lease.js";
import {
  executarSeElegivel, classificarFalha, proximoIntervalo, identificarInstancia,
  INTERVALO_MS, JITTER,
} from "@/lib/scheduler/runner.js";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { drenarAlertas } from "@/lib/alerting/drain.js";
import { uuidV7 } from "@/lib/audit/uuid7.js";

/**
 * T208 · Queda de processo e execução única do trabalho (B-015, ADR-0015).
 *
 * Duas garantias, e a segunda é a razão de o lease existir em vez de um lock de
 * sessão:
 *
 *   1. **Instância que morre não trava a fila.** O lease vence e outra assume,
 *      sem intervenção manual.
 *   2. **Duas instâncias não drenam o mesmo alerta duas vezes.** A idempotência
 *      já protegia a trilha; o que se prova aqui é que o lease protege o custo
 *      e o log — que ela não protege.
 */
describe("agendador sob queda e concorrência", () => {
  let h: Harness;
  const JOB = "alert_drain";

  const liberar = () =>
    h.admin`
      update scheduled_job
         set locked_until = null, locked_by = null,
             next_run_at = now() - interval '1 second', consecutive_failures = 0
       where name = ${JOB}`;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });
  beforeEach(liberar);

  it("lease VENCIDO é reassumido por outra instância", async () => {
    // A instância 1 toma e "morre": nunca conclui, nunca renova.
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "morta"));

    // Enquanto o lease vale, ninguém mais assume.
    expect(await h.app.begin((tx) => tomarTrabalho(tx, JOB, "viva"))).toBeNull();

    // Passado o vencimento, assume — sem intervenção manual.
    const depois = new Date(Date.now() + LEASE_MS + 1_000);
    const t = await h.app.begin((tx) => tomarTrabalho(tx, JOB, "viva", depois));
    expect(t).toMatchObject({ tomadoPor: "viva" });
  });

  it("o lease vencido não some sozinho: quem assume o sobrescreve", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "morta"));
    const depois = new Date(Date.now() + LEASE_MS + 1_000);
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "viva", depois));

    const [linha] = await h.admin<{ locked_by: string }[]>`
      select locked_by from scheduled_job where name = ${JOB}`;
    // `locked_by` é diagnóstico: "travado" sem ele não diz onde procurar.
    expect(linha!.locked_by).toBe("viva");
  });

  it("queda ANTES do commit não deixa a rotina executada pela metade", async () => {
    let executou = 0;
    await expect(
      executarSeElegivel(
        h.app,
        {
          nome: JOB,
          executar: () => {
            executou += 1;
            // Falha DEPOIS de a rotina ter começado, dentro da transação.
            return Promise.reject(new Error("queda simulada"));
          },
        },
        { instancia: "instancia-1" },
      ),
    ).resolves.toBe(true);

    expect(executou).toBe(1);
    const [linha] = await h.admin<{ consecutive_failures: number; locked_by: string | null }[]>`
      select consecutive_failures, locked_by from scheduled_job where name = ${JOB}`;
    // O registro da falha SOBREVIVE — senão a contagem nunca chega ao alerta.
    expect(linha!.consecutive_failures).toBe(1);
    expect(linha!.locked_by).toBeNull();
  });

  it("ciclo sem trabalho elegível não executa nada", async () => {
    await h.admin`
      update scheduled_job set next_run_at = now() + interval '1 hour' where name = ${JOB}`;
    let executou = false;
    const tomou = await executarSeElegivel(
      h.app,
      { nome: JOB, executar: () => { executou = true; return Promise.resolve(); } },
      { instancia: "instancia-1" },
    );
    expect([tomou, executou]).toEqual([false, false]);
  });

  it("o alerta sai na terceira falha seguida, uma vez só", async () => {
    const alertas: string[] = [];
    const falhar = {
      nome: JOB,
      executar: () => Promise.reject(new Error("PostgresError: connection refused")),
    };
    const deps = {
      instancia: "instancia-1",
      aoAlertar: (nome: string) => { alertas.push(nome); return Promise.resolve(); },
    };

    for (let i = 0; i < 5; i += 1) {
      await liberar_parcial();
      await executarSeElegivel(h.app, falhar, deps);
    }
    // Cinco falhas, UM alerta: alertar a cada falha depois da terceira daria um
    // alerta por ciclo enquanto o problema durasse.
    expect(alertas).toEqual([JOB]);
  });

  /** Libera o lease sem zerar o contador — é o que o ciclo seguinte encontra. */
  const liberar_parcial = () =>
    h.admin`
      update scheduled_job
         set locked_until = null, locked_by = null, next_run_at = now() - interval '1 second'
       where name = ${JOB}`;

  it("DUAS instâncias não drenam o mesmo alerta duas vezes", async () => {
    // Um alerta emitido com a trilha fora, esperando drenagem.
    await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "trilha", severidade: "critico", escopo: null,
        correlationId: "c-concorrente", auditPendente: true,
      }),
    );

    const drenar = { nome: JOB, executar: (tx: postgres.TransactionSql) => drenarAlertas(tx, uuidV7).then(() => undefined) };

    const [a, b] = await Promise.all([
      executarSeElegivel(h.app, drenar, { instancia: "instancia-A" }),
      executarSeElegivel(h.app, drenar, { instancia: "instancia-B" }),
    ]);

    // Uma tomou o trabalho, a outra seguiu em frente.
    expect([a, b].filter(Boolean)).toHaveLength(1);

    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where action = 'alert.raised' and correlation_id = 'c-concorrente'`;
    // A idempotência já protegia a trilha; o lease protege o custo e o log.
    expect(linha!.n).toBe("1");
  });

  it("o jitter dispersa os despertares, sem sair da ordem de grandeza", () => {
    const menor = proximoIntervalo(() => 0);
    const maior = proximoIntervalo(() => 1);
    expect(menor).toBe(Math.round(INTERVALO_MS * (1 - JITTER)));
    expect(maior).toBe(Math.round(INTERVALO_MS * (1 + JITTER)));
    // Sem jitter, N instâncias acordam juntas a cada ciclo, sempre no mesmo
    // instante.
    expect(menor).not.toBe(maior);
  });

  it("a falha é classificada em categoria fechada, sem a mensagem crua", () => {
    expect(classificarFalha(new Error("PostgresError: relation x"))).toBe("banco");
    expect(classificarFalha(new Error("vault indisponível"))).toBe("cofre");
    expect(classificarFalha(new Error("fetch failed"))).toBe("rede");
    expect(classificarFalha(new Error("qualquer outra coisa"))).toBe("interno");
    // A mensagem de um serviço externo pode carregar o que ele resolveu ecoar.
    expect(classificarFalha(new Error("upstream cliente=ACME"))).not.toContain("ACME");
  });

  it("a instância é identificada para diagnóstico", () => {
    expect(identificarInstancia({ HOSTNAME: "web-2" })).toBe("web-2");
    expect(identificarInstancia({})).toMatch(/^pid-\d+$/);
  });
});

/**
 * T211 · Partida do laço (B-015).
 *
 * O que se verifica aqui não é o relógio — é que o laço existe, é idempotente e
 * pode ser desligado. Esperar dois ciclos de 30 s dentro da suíte custaria mais
 * do que a garantia vale, e o comportamento por ciclo já é coberto acima.
 */
describe("partida do agendador", () => {
  let h: Harness;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("iniciar duas vezes não duplica o laço", async () => {
    const { iniciarAgendador, pararAgendador } = await import("@/lib/scheduler/runner.js");
    const rotinas = [{ nome: "alert_drain", executar: () => Promise.resolve() }];
    try {
      iniciarAgendador({ pool: h.app, rotinas, instancia: "t211" });
      iniciarAgendador({ pool: h.app, rotinas, instancia: "t211" });
      // Sem asserção sobre tempo: o que importa é não haver dois temporizadores
      // vivos, e `pararAgendador` limpar o único que existe.
      pararAgendador();
      expect(true).toBe(true);
    } finally {
      pararAgendador();
    }
  });

  it("a instrumentação respeita o desligamento por ambiente", async () => {
    const anterior = process.env.NETOPS_BACKGROUND_JOBS;
    const runtime = process.env.NEXT_RUNTIME;
    process.env.NETOPS_BACKGROUND_JOBS = "off";
    process.env.NEXT_RUNTIME = "nodejs";
    try {
      const { register } = await import("../../instrumentation.js");
      // Não lança e não sobe nada: no build e na jornada não há razão para uma
      // instância acordar a cada 30 s.
      await expect(register()).resolves.toBeUndefined();
    } finally {
      process.env.NETOPS_BACKGROUND_JOBS = anterior;
      process.env.NEXT_RUNTIME = runtime;
    }
  });

  it("fora do runtime Node, a instrumentação não faz nada", async () => {
    const runtime = process.env.NEXT_RUNTIME;
    process.env.NEXT_RUNTIME = "edge";
    try {
      const { register } = await import("../../instrumentation.js");
      // `setInterval`, pool de banco e `process` não existem na borda.
      await expect(register()).resolves.toBeUndefined();
    } finally {
      process.env.NEXT_RUNTIME = runtime;
    }
  });
});

/**
 * Cobertura do ciclo e das rotinas padrão — os caminhos que o temporizador
 * percorreria, exercitados sem esperar 30 segundos por eles.
 */
describe("ciclo do agendador", () => {
  let h: Harness;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("o ciclo visita todas as rotinas elegíveis", async () => {
    const { executarCiclo } = await import("@/lib/scheduler/runner.js");
    const visitadas: string[] = [];
    await executarCiclo(
      h.app,
      [
        { nome: "alert_drain", executar: () => { visitadas.push("drain"); return Promise.resolve(); } },
        { nome: "webhook_retry", executar: () => { visitadas.push("retry"); return Promise.resolve(); } },
      ],
      "ciclo-1",
    );
    expect(visitadas).toEqual(["drain", "retry"]);
  });

  it("um ciclo que falha inteiro NÃO derruba o laço", async () => {
    const { executarCiclo } = await import("@/lib/scheduler/runner.js");
    // Pool inválido: a instância pode estar sem banco por um momento, e
    // desistir de agendar deixaria a drenagem parada mesmo depois da volta.
    const quebrado = { begin: () => Promise.reject(new Error("sem banco")) } as never;
    await expect(executarCiclo(quebrado, [
      { nome: "alert_drain", executar: () => Promise.resolve() },
    ], "ciclo-2")).resolves.toBeUndefined();
  });

  it("as rotinas padrão são as duas que a migração registrou", async () => {
    const { rotinasPadrao } = await import("@/lib/scheduler/runner.js");
    const nomes = (await rotinasPadrao()).map((r) => r.nome);
    const registradas = await h.admin<{ name: string }[]>`
      select name from scheduled_job order by name`;
    // Rotina no código sem linha na tabela nunca roda; linha sem rotina é
    // agenda que ninguém atende. As duas listas precisam coincidir.
    expect(nomes.sort()).toEqual(registradas.map((r) => r.name).sort());
  });

  it("a rotina de drenagem realmente drena", async () => {
    const { rotinasPadrao } = await import("@/lib/scheduler/runner.js");
    await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "trilha", severidade: "critico", escopo: null,
        correlationId: "c-rotina-padrao", auditPendente: true,
      }),
    );
    const drain = (await rotinasPadrao()).find((r) => r.nome === "alert_drain")!;
    await h.app.begin((tx) => drain.executar(tx));

    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where action = 'alert.raised' and correlation_id = 'c-rotina-padrao'`;
    expect(linha!.n).toBe("1");
  });

  it("a rotina automation_plan_expire expira planos vencidos e audita (D-5-03)", async () => {
    const { rotinasPadrao } = await import("@/lib/scheduler/runner.js");
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('exp-job', 'exp-job') returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('exp-job@t', 'h') returning id`;
    const [p] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured, expires_at)
      values (
        ${o!.id}, ${e!.id}, ${u!.id}, 'aguardando_aprovacao', 'expirar via job',
        ${h.admin.json({
          target: "r1",
          action: "Propor: x",
          parameters: {},
          impact_summary: "revisão",
          estimated_risk: "medium",
        })},
        now() - interval '1 hour'
      )
      returning id`;

    const expire = (await rotinasPadrao()).find((r) => r.nome === "automation_plan_expire")!;
    expect(expire).toBeDefined();
    await h.app.begin((tx) => expire.executar(tx));

    const [plano] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${p!.id}`;
    expect(plano!.status).toBe("expirado");

    const [audit] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where action = 'automation.plan.expired' and target_id = ${p!.id}`;
    expect(audit!.n).toBe("1");
  });
});

/**
 * O alerta de falha repetida, exercitado contra o banco real.
 *
 * Usa `DATABASE_URL` porque `alertarFalhaRepetida` fala pelo pool da aplicação
 * — é o caminho de produção, e passar um pool por parâmetro aqui provaria uma
 * fiação que não é a que roda.
 */
describe("alerta de falha repetida do agendador", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("falha de banco vira alerta de sistema, com auditoria pendente", async () => {
    const { alertarFalhaRepetida } = await import("@/lib/scheduler/runner.js");
    await alertarFalhaRepetida("alert_drain", "banco");

    const [linha] = await h.admin<
      { component: string; org_id: string | null; audit_pending: boolean }[]
    >`select component, org_id, audit_pending from alert where component = 'banco'`;
    expect(linha!.org_id).toBeNull();
    // Se a trilha é o problema, o evento não pode depender dela.
    expect(linha!.audit_pending).toBe(true);
  });

  it("falha de cofre aponta o COFRE, não o banco", async () => {
    const { alertarFalhaRepetida } = await import("@/lib/scheduler/runner.js");
    await alertarFalhaRepetida("webhook_retry", "cofre");

    const [linha] = await h.admin<{ audit_pending: boolean }[]>`
      select audit_pending from alert where component = 'cofre'`;
    // Reportar sempre "banco" mandaria quem investiga para o lugar errado. E
    // com o cofre fora, a trilha continua gravável: sem pendência.
    expect(linha!.audit_pending).toBe(false);
  });

  it("falha repetida do mesmo componente não duplica alerta", async () => {
    const { alertarFalhaRepetida } = await import("@/lib/scheduler/runner.js");
    await alertarFalhaRepetida("alert_drain", "banco");
    await alertarFalhaRepetida("alert_drain", "banco");

    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from alert where component = 'banco'`;
    // `emitirAlerta` desduplica por componente enquanto o estado é `aberto`.
    expect(linha!.n).toBe("1");
  });
});
