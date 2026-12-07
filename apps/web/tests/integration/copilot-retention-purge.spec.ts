import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T637 · Expurgo de conversas/mensagens do Copiloto após 90 dias (FR-013,
 * decisão PM de retenção 2026-09-02).
 *
 * Mesma disciplina de `retention-purge.spec.ts`: roda o script `psql` de
 * VERDADE — substituir por chamada direta ao driver provaria o substituto,
 * não o script que o operador realmente executa. `describe.skipIf(!temPsql)`
 * pula quando o binário não está disponível no ambiente, nunca quando a
 * garantia falha.
 *
 * DEPENDE de `db/maintenance/purge_copilot_conversations.sql` (T637,
 * já criado).
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const S = "db/maintenance/purge_copilot_conversations.sql";

const temPsql = (() => {
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!temPsql)("expurgo de conversas do Copiloto (90 dias)", () => {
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

  const base = { org_id: "", executor: "operador.teste", reason: "retencao" };

  beforeAll(async () => {
    h = await startHarness();
    url = h.container.getConnectionUri();

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org T637', ${`org-t637-${Date.now()}`})
      returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values (${`u-t637-${Date.now()}`}, 'hash') returning id`;
    usuario = u!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const conversa = async (criadaHaDias: number, arquivadaHaDias: number | null = null) => {
    const [c] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title, created_at, archived_at)
      values (${org}, ${env}, ${usuario}, ${`conv-${Math.random()}`},
              now() - (${String(criadaHaDias)} || ' days')::interval,
              ${arquivadaHaDias !== null
                ? h.admin`now() - (${String(arquivadaHaDias)} || ' days')::interval`
                : null})
      returning id`;
    await h.admin`
      insert into copilot_message (conversation_id, org_id, environment_id, role, content_markdown, correlation_id, created_at)
      values (${c!.id}, ${org}, ${env}, 'user', 'pergunta de teste', ${crypto.randomUUID()},
              now() - (${String(criadaHaDias)} || ' days')::interval)`;
    return c!.id;
  };

  it("conversa mais nova que 90 dias permanece intocada", async () => {
    const recente = await conversa(30);
    purgar({ ...base, org_id: org });
    const ids = (await h.admin<{ id: string }[]>`select id from copilot_conversation`).map((r) => r.id);
    expect(ids).toContain(recente);
  });

  it("conversa mais antiga que 90 dias, com suas mensagens, é expurgada", async () => {
    const antiga = await conversa(120);
    purgar({ ...base, org_id: org });
    const ids = (await h.admin<{ id: string }[]>`select id from copilot_conversation`).map((r) => r.id);
    expect(ids).not.toContain(antiga);
    const mensagens = await h.admin<{ id: string }[]>`
      select id from copilot_message where conversation_id = ${antiga}`;
    expect(mensagens).toEqual([]);
  });

  it("o expurgo entra na trilha como `copilot.retention.purge`, com a contagem", async () => {
    await conversa(150);
    await conversa(200);
    purgar({ ...base, org_id: org });
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'copilot.retention.purge' order by occurred_at desc limit 1`;
    expect(linha).toBeDefined();
    expect(linha!.params_masked.policy_days).toBe(90);
    expect(linha!.params_masked.executor).toBe("operador.teste");
    expect(Number(linha!.params_masked.row_count)).toBeGreaterThanOrEqual(1);
  });

  it("o registro do expurgo NÃO é, ele mesmo, expurgável (retenção infinita)", async () => {
    const [linha] = await h.admin<{ infinito: boolean }[]>`
      select retention_until = 'infinity' as infinito
        from audit_log where action = 'copilot.retention.purge' limit 1`;
    expect(linha?.infinito).toBe(true);
  });

  it("nada vencido: avisa e não gera segundo evento", async () => {
    const antes = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'copilot.retention.purge'`;
    const saida = purgar({ ...base, org_id: org });
    expect(saida).toMatch(/nenhuma conversa do Copiloto vencida|nada vencido/);
    const depois = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'copilot.retention.purge'`;
    expect(depois[0]!.n).toBe(antes[0]!.n);
  });

  it("a organização vizinha não é tocada pelo expurgo", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org B 637', ${`org-b-637-${Date.now()}`})
      returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod') returning id`;
    const [outroUsuario] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`u-b-637-${Date.now()}`}, 'hash') returning id`;
    const [alheia] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title, created_at)
      values (${outra!.id}, ${outroEnv!.id}, ${outroUsuario!.id}, 'conv-alheia',
              now() - interval '400 days') returning id`;

    purgar({ ...base, org_id: org });

    const ids = (await h.admin<{ id: string }[]>`select id from copilot_conversation`).map((r) => r.id);
    expect(ids).toContain(alheia!.id);
  });

  it("nenhuma exportação prévia é feita — expurgo administrativo, sem cópia na aplicação (data-model.md)", () => {
    const conteudo = spawnSync("grep", ["-i", "-E", "copy|export", join(RAIZ, S)], { encoding: "utf8" });
    // O script pode legitimamente não conter nenhuma das duas palavras; o que
    // reprova é achar rotina de exportação de conteúdo purgado.
    if (conteudo.stdout) {
      expect(conteudo.stdout).not.toMatch(/copy.*to\s+['"]?\//i);
    }
  });
});
