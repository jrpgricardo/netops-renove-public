import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T152 · Expurgo por tipo de dado (FR-018, SC-011).
 *
 * O script roda pelo `psql` DE VERDADE, com `-v`, como o operador rodaria.
 * Substituir as variáveis por conta própria provaria o substituto — foi assim
 * que `administer_organization.sql` atravessou o 1A.1 inteiro sem funcionar.
 *
 * O caso que dá sentido ao arquivo é o do **alerta aberto**: prazo não fecha
 * incidente. Um expurgo que leva embora trabalho pendente de alguém troca uma
 * tabela limpa por um problema que ninguém mais sabe que existe.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const S = "db/maintenance/purge_by_kind.sql";

const temPsql = (() => {
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!temPsql)("expurgo por tipo de dado", () => {
  let h: Harness;
  let url: string;
  let org: string;
  let env: string;
  let usuario: string;

  const purgar = (vars: Record<string, string | number>) => {
    const args = ["-v", "ON_ERROR_STOP=1"];
    for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
    args.push("-f", join(RAIZ, S));
    const r = spawnSync("psql", [url, ...args], { encoding: "utf8" });
    const saida = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    if (r.status !== 0) throw new Error(saida);
    return saida;
  };

  const base = { org_id: "", scope_kind: "", executor: "operador.teste", reason: "retencao" };

  beforeAll(async () => {
    h = await startHarness();
    url = h.container.getConnectionUri();

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug, retention_days)
      values ('Org T152', ${`org-t152-${Date.now()}`}, 90) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash, status)
      values (${`u-t152-${Date.now()}`}, 'hash', 'ativo') returning id`;
    usuario = u!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  const sessao = (opts: { revogadaHa?: number; expiraEm?: number }) =>
    h.admin`
      insert into session (user_id, active_org_id, active_env_id, created_at, expires_at, revoked_at)
      values (${usuario}, ${org}, ${env},
              now() - interval '400 days',
              ${opts.expiraEm !== undefined
                ? h.admin`now() - (${String(opts.expiraEm)} || ' days')::interval`
                : h.admin`now() + interval '1 day'`},
              ${opts.revogadaHa !== undefined
                ? h.admin`now() - (${String(opts.revogadaHa)} || ' days')::interval`
                : null})
      returning id`;

  /**
   * As restrições de 0013 amarram estado e datas: `resolvido` exige
   * `resolved_at`, os outros estados o proíbem; e `audit_pending` exige
   * `audit_event_id` nulo. O helper respeita as duas — montar fixture que
   * viola a própria tabela provaria só que a tabela se defende.
   */
  const alerta = (state: string, resolvidoHa: number | null, pendente = false) =>
    h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, state, runbook_ref,
         correlation_id, first_seen_at, resolved_at, audit_pending, audit_event_id)
      values (${org}, ${env}, 'trilha', 'critico', ${state}, 'runbooks/trilha',
              ${`c-${Math.random()}`}, now() - interval '400 days',
              ${state === "resolvido" && resolvidoHa !== null
                ? h.admin`now() - (${String(resolvidoHa)} || ' days')::interval`
                : null},
              ${pendente}, ${pendente ? null : crypto.randomUUID()})
      returning id`;

  it("`execution_record` é recusado — expurgo sem sujeito é mudo, não conservador", () => {
    expect(() => purgar({ ...base, org_id: org, scope_kind: "execution_record" })).toThrow(
      /tipo_de_retencao_invalido/,
    );
  });

  it("`audit_event` é recusado aqui: a trilha tem rotina própria", () => {
    expect(() => purgar({ ...base, org_id: org, scope_kind: "audit_event" })).toThrow(
      /rotina própria/,
    );
  });

  it("sessão encerrada e vencida sai; sessão ativa fica", async () => {
    const [vencida] = await sessao({ revogadaHa: 200 });
    const [viva] = await sessao({});
    const [recente] = await sessao({ revogadaHa: 10 });

    purgar({ ...base, org_id: org, scope_kind: "session" });

    const restantes = await h.admin<{ id: string }[]>`select id from session`;
    const ids = restantes.map((r) => r.id);
    expect(ids).not.toContain(vencida!.id);
    // Sessão viva não é lixo: é alguém usando o produto agora.
    expect(ids).toContain(viva!.id);
    // Encerrada há 10 dias, com prazo de 90: ainda não venceu.
    expect(ids).toContain(recente!.id);
  });

  it("o expurgo entra na trilha, com o tipo e a contagem", async () => {
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'retention.purge' and params_masked->>'scope_kind' = 'session'`;
    expect(linha!.params_masked.row_count).toBe(1);
    expect(linha!.params_masked.policy_days).toBe(90);
    expect(linha!.params_masked.executor).toBe("operador.teste");
  });

  it("o registro do expurgo NÃO é expurgável", async () => {
    // Comparado no BANCO: `timestamptz 'infinity'` chega ao driver como
    // `Invalid Date`, e um teste que compara texto do lado do JavaScript
    // reprovaria o valor certo.
    const [linha] = await h.admin<{ infinito: boolean }[]>`
      select retention_until = 'infinity' as infinito
        from audit_log where action = 'retention.purge' limit 1`;
    expect(linha!.infinito).toBe(true);
  });

  it("alerta ABERTO nunca vence, por mais antigo que seja", async () => {
    const [aberto] = await alerta("aberto", null);
    const [resolvido] = await alerta("resolvido", 200);

    purgar({ ...base, org_id: org, scope_kind: "alert" });

    const ids = (await h.admin<{ id: string }[]>`select id from alert`).map((a) => a.id);
    // Prazo não fecha incidente.
    expect(ids).toContain(aberto!.id);
    expect(ids).not.toContain(resolvido!.id);
  });

  it("alerta reconhecido e vencido também sai", async () => {
    const [reconhecido] = await alerta("reconhecido", 200);
    purgar({ ...base, org_id: org, scope_kind: "alert" });
    const ids = (await h.admin<{ id: string }[]>`select id from alert`).map((a) => a.id);
    expect(ids).not.toContain(reconhecido!.id);
  });

  it("alerta com auditoria pendente NÃO sai — a trilha ainda não o viu", async () => {
    const [pendente] = await alerta("resolvido", 200, true);
    purgar({ ...base, org_id: org, scope_kind: "alert" });
    const ids = (await h.admin<{ id: string }[]>`select id from alert`).map((a) => a.id);
    // Apagá-lo levaria embora a única cópia do que a drenagem ainda deve levar.
    expect(ids).toContain(pendente!.id);
  });

  it("nada vencido: avisa e não gera evento", async () => {
    const antes = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'retention.purge'`;
    const saida = purgar({ ...base, org_id: org, scope_kind: "session" });
    expect(saida).toMatch(/nada vencido/);
    const depois = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'retention.purge'`;
    // Um registro de "descartei zero" por execução transformaria a trilha em
    // log de cron.
    expect(depois[0]!.n).toBe(antes[0]!.n);
  });

  it("o prazo usado é o do PRÓPRIO tipo, não o da trilha", async () => {
    await h.admin`
      insert into retention_policy (org_id, scope_kind, retention_days)
      values (${org}, 'alert', 365)
      on conflict (org_id, scope_kind) do update set retention_days = 365`;
    const [antigo] = await alerta("resolvido", 200);

    purgar({ ...base, org_id: org, scope_kind: "alert" });

    const ids = (await h.admin<{ id: string }[]>`select id from alert`).map((a) => a.id);
    // 200 dias é vencido para 90 e não para 365: sem o filtro por tipo, o
    // alerta herdaria o prazo da trilha e o expurgo por tipo seria só no nome.
    expect(ids).toContain(antigo!.id);
  });

  it("a organização vizinha não é tocada", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org B', ${`org-b-${Date.now()}`})
      returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod')
      returning id`;
    const [alheio] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, state, runbook_ref,
         correlation_id, first_seen_at, resolved_at, audit_event_id)
      values (${outra!.id}, ${outroEnv!.id}, 'trilha', 'critico', 'resolvido',
              'runbooks/trilha', 'c-alheio', now() - interval '400 days',
              now() - interval '300 days', ${crypto.randomUUID()})
      returning id`;

    purgar({ ...base, org_id: org, scope_kind: "alert" });

    const ids = (await h.admin<{ id: string }[]>`select id from alert`).map((a) => a.id);
    expect(ids).toContain(alheio!.id);
  });
});
