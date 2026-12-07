import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import {
  tomarTrabalho, renovarLease, concluirComSucesso, concluirComFalha,
  deveAlertar, LEASE_MS, FALHAS_PARA_ALERTAR,
} from "@/lib/scheduler/lease.js";

/**
 * T207 · Exclusão mútua do lease (B-015, ADR-0015).
 *
 * O caso central roda com **duas conexões de verdade, concorrentes**. Um teste
 * sequencial passaria com qualquer implementação — inclusive uma sem lock
 * nenhum —, e provaria apenas que chamar duas vezes seguidas devolve resultados
 * diferentes, que não é a pergunta.
 */
describe("lease do agendador", () => {
  let h: Harness;

  const JOB = "alert_drain";
  const daquiA = (ms: number) => new Date(Date.now() + ms);

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  // RCA 2026-09-10: container.stop sob carga pode ultrapassar o default 10s do hook.
  afterAll(async () => { await h?.stop(); }, 60_000);

  beforeEach(async () => {
    await h.admin`
      update scheduled_job
         set locked_until = null, locked_by = null,
             next_run_at = now() - interval '1 second',
             consecutive_failures = 0, last_error_kind = null
       where name = ${JOB}`;
  });

  it("as migrações registraram as rotinas, elegíveis desde o início", async () => {
    const linhas = await h.admin<{ name: string }[]>`
      select name from scheduled_job order by name`;
    // `cert_expiry` entrou na 0020 (T213); `validation_orphan_recovery` na 0027
    // (Inc 2). `automation_execution_timeout` na 0042 (W8). Rotina no código sem linha aqui nunca roda.
    expect(linhas.map((l) => l.name)).toEqual([
      "alert_drain", "automation_execution_timeout", "automation_plan_expire", "cert_expiry",
      "napalm_coleta", "retention_purge",
      "validation_orphan_recovery", "validation_sc002_metric", "webhook_retry",
    ]);
  });

  it("uma instância toma o trabalho", async () => {
    const t = await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    expect(t).toMatchObject({ nome: JOB, tomadoPor: "instancia-1" });
  });

  it("DUAS conexões simultâneas: só uma leva", async () => {
    // O ponto do arquivo. As duas transações abrem juntas e disputam a mesma
    // linha; `FOR UPDATE SKIP LOCKED` faz a segunda seguir em frente em vez de
    // esperar ou falhar.
    const [a, b] = await Promise.all([
      h.app.begin(async (tx) => {
        const t = await tomarTrabalho(tx, JOB, "instancia-A");
        // Segura a transação aberta enquanto a outra tenta.
        await tx`select pg_sleep(0.4)`;
        return t;
      }),
      h.app.begin(async (tx) => {
        await tx`select pg_sleep(0.1)`;
        return tomarTrabalho(tx, JOB, "instancia-B");
      }),
    ]);

    const tomados = [a, b].filter((t) => t !== null);
    expect(tomados).toHaveLength(1);
  });

  it("dez tentativas concorrentes ainda produzem UM vencedor", async () => {
    const tentativas = Array.from({ length: 10 }, (_, i) =>
      h.app.begin(async (tx) => {
        const t = await tomarTrabalho(tx, JOB, `instancia-${i}`);
        if (t) await tx`select pg_sleep(0.3)`;
        return t;
      }),
    );
    const resultados = await Promise.all(tentativas);
    expect(resultados.filter((t) => t !== null)).toHaveLength(1);
  });

  it("trabalho já tomado não é retomado enquanto o lease vale", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    const segunda = await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-2"));
    expect(segunda).toBeNull();
  });

  it("trabalho fora da hora não é tomado", async () => {
    await h.admin`
      update scheduled_job set next_run_at = now() + interval '1 hour' where name = ${JOB}`;
    expect(await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"))).toBeNull();
  });

  it("a renovação estende o lease de quem é dono", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    const [antes] = await h.admin<{ locked_until: Date }[]>`
      select locked_until from scheduled_job where name = ${JOB}`;

    const ok = await h.app.begin((tx) =>
      renovarLease(tx, JOB, "instancia-1", new Date(Date.now() + 1_000)),
    );
    expect(ok).toBe(true);

    const [depois] = await h.admin<{ locked_until: Date }[]>`
      select locked_until from scheduled_job where name = ${JOB}`;
    expect(depois!.locked_until.getTime()).toBeGreaterThan(antes!.locked_until.getTime());
  });

  it("quem NÃO é dono não renova — e descobre isso", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    const ok = await h.app.begin((tx) => renovarLease(tx, JOB, "instancia-2"));
    // Se o lease já venceu e outra assumiu, esta precisa descobrir e parar.
    expect(ok).toBe(false);
  });

  it("concluir com sucesso libera o lease e agenda a próxima", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    const proxima = daquiA(30_000);
    await h.app.begin((tx) => concluirComSucesso(tx, JOB, "instancia-1", proxima));

    const [linha] = await h.admin<
      { locked_until: Date | null; locked_by: string | null; last_ok_at: Date | null }[]
    >`select locked_until, locked_by, last_ok_at from scheduled_job where name = ${JOB}`;
    expect(linha!.locked_until).toBeNull();
    expect(linha!.locked_by).toBeNull();
    expect(linha!.last_ok_at).not.toBeNull();
  });

  it("o sucesso ZERA o contador de falhas seguidas", async () => {
    await h.admin`update scheduled_job set consecutive_failures = 2 where name = ${JOB}`;
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    await h.app.begin((tx) => concluirComSucesso(tx, JOB, "instancia-1", daquiA(30_000)));

    const [linha] = await h.admin<{ consecutive_failures: number }[]>`
      select consecutive_failures from scheduled_job where name = ${JOB}`;
    // O contador mede falhas SEGUIDAS: uma execução boa quebra a sequência.
    expect(linha!.consecutive_failures).toBe(0);
  });

  it("a falha libera o lease, reagenda e conta", async () => {
    await h.app.begin((tx) => tomarTrabalho(tx, JOB, "instancia-1"));
    const n = await h.app.begin((tx) =>
      concluirComFalha(tx, JOB, "instancia-1", "banco", daquiA(30_000)),
    );
    expect(n).toBe(1);

    const [linha] = await h.admin<{ locked_by: string | null; last_error_kind: string }[]>`
      select locked_by, last_error_kind from scheduled_job where name = ${JOB}`;
    // Falhar não tira o trabalho da fila.
    expect(linha!.locked_by).toBeNull();
    expect(linha!.last_error_kind).toBe("banco");
  });

  it("o alerta sai na terceira falha seguida, e só nela", () => {
    expect([1, 2, 3, 4, 5].map(deveAlertar)).toEqual([false, false, true, false, false]);
    expect(FALHAS_PARA_ALERTAR).toBe(3);
  });

  it("o lease dura MAIS que o intervalo do laço", async () => {
    const { INTERVALO_MS } = await import("@/lib/scheduler/runner.js");
    // Se durasse menos, a instância seguinte assumiria enquanto a primeira
    // ainda executa — a duplicação que o mecanismo existe para impedir.
    expect(LEASE_MS).toBeGreaterThan(INTERVALO_MS);
  });

  it("a aplicação não pode INSERIR nem APAGAR rotina", async () => {
    const [g] = await h.app<{ ins: boolean; del: boolean; upd: boolean }[]>`
      select has_table_privilege(current_user, 'scheduled_job', 'INSERT') as ins,
             has_table_privilege(current_user, 'scheduled_job', 'DELETE') as del,
             has_table_privilege(current_user, 'scheduled_job', 'UPDATE') as upd`;
    // Rotina nova é mudança de código, não de dado; e apagar a linha apagaria o
    // histórico de falhas junto, quando ele é a única pista.
    expect([g!.ins, g!.del, g!.upd]).toEqual([false, false, true]);
  });

  it("meio lease é recusado pelo banco", async () => {
    await expect(
      h.admin`update scheduled_job set locked_until = now() where name = ${JOB}`,
    ).rejects.toThrow(/scheduled_job_lease_coerente/);
  });
});
