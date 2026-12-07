import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * B-016 · Os papéis do banco, verificados (FR-004, SR-001).
 *
 * Este arquivo existe porque uma garantia de isolamento provada por um papel
 * que ignora isolamento não é garantia nenhuma. `netops_owner` era o usuário do
 * contêiner, que nasce **superusuário** e passa por cima de RLS — inclusive
 * `FORCE`. Durante toda a US3, cada teste que gravava por ele exercitava
 * política nenhuma.
 *
 * O que se fixa aqui é o atributo dos papéis, no banco, para que a próxima
 * mudança de harness tropece nisto antes de chegar à revisão.
 */
describe("atributos dos papéis do banco", () => {
  let h: Harness;

  const atributos = (nome: string) =>
    h.owner<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }[]>`
      select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = ${nome}`;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  // RCA 2026-09-10: container.stop sob carga pode ultrapassar o default 10s do hook.
  afterAll(async () => { await h?.stop(); }, 60_000);

  it("`netops_app` não é superusuário e não ignora RLS", async () => {
    const [r] = await atributos("netops_app");
    expect(r).toMatchObject({ rolsuper: false, rolbypassrls: false, rolcreaterole: false });
  });

  it("`netops_owner` não é superusuário e NÃO ignora RLS", async () => {
    const [r] = await atributos("netops_owner");
    // A correção de B-016: o dono passa a ser submetido às políticas, e o que
    // os testes provam por ele passa a valer.
    expect(r).toMatchObject({ rolsuper: false, rolbypassrls: false });
  });

  it("`netops_admin` não é superusuário; o BYPASSRLS é a exceção declarada", async () => {
    const [r] = await atributos("netops_admin");
    expect(r!.rolsuper).toBe(false);
    // Provisionar tenant e varrer ambientes são atos que a RLS não pode
    // permitir por construção: `organization` tem política `id = current_org()`,
    // e criar uma organização exigiria já estar dentro dela. A brecha estaria em
    // a APLICAÇÃO usar este papel — e ela não usa.
    expect(r!.rolbypassrls).toBe(true);
  });

  it("nenhum papel usado pela aplicação ou pelos testes é superusuário", async () => {
    const linhas = await h.owner<{ rolname: string }[]>`
      select rolname from pg_roles
       where rolname in ('netops_app', 'netops_owner', 'netops_admin')
         and rolsuper`;
    expect(linhas).toEqual([]);
  });

  it("o papel de BOOTSTRAP não é usado por conexão nenhuma do harness", async () => {
    // Ele aplica as migrações e some. Se voltasse, voltaria com ele a cegueira
    // que este arquivo existe para impedir.
    const usuarios = await Promise.all(
      [h.app, h.owner, h.admin].map(async (c) => {
        const [r] = await c<{ u: string }[]>`select current_user as u`;
        return r!.u;
      }),
    );
    expect(usuarios).toEqual(["netops_app", "netops_owner", "netops_admin"]);
    expect(usuarios).not.toContain("netops_boot");
  });

  it("o dono é DE FATO submetido à RLS: sem escopo, não lê a trilha", async () => {
    // A prova que fecha B-016. Antes, esta consulta devolveria tudo.
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('papeis', 'papeis') returning id`;
    const [env] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org!.id}, 'prod', 'prod')
      returning id`;
    await h.admin`
      insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
      values (${org!.id}, ${env!.id}, 'auth.logout', 'sucesso', 'c-papeis', 'infinity')`;

    const semEscopo = await h.owner<{ id: string }[]>`
      select id from audit_log where correlation_id = 'c-papeis'`;
    expect(semEscopo).toHaveLength(0);

    const comEscopo = await h.owner.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org!.id}, true),
                      set_config('app.current_env', ${env!.id}, true)`;
      return tx<{ id: string }[]>`select id from audit_log where correlation_id = 'c-papeis'`;
    });
    expect(comEscopo).toHaveLength(1);
  });

  it("o dono também não CRIA organização — provisionar é ato de plataforma", async () => {
    await expect(
      h.owner`insert into organization (name, slug) values ('proibida', 'proibida')`,
    ).rejects.toThrow(/row-level security/i);
  });

  it("as tabelas pertencem ao dono, e não ao bootstrap", async () => {
    const alheias = await h.owner<{ tablename: string }[]>`
      select tablename from pg_tables
       where schemaname = 'public' and tableowner <> 'netops_owner'`;
    // Sem a posse, o descarte não consegue desabilitar o trigger de
    // imutabilidade sem ser superusuário — e `FORCE` não valeria para o dono
    // de verdade, que é o ponto todo.
    expect(alheias).toEqual([]);
  });
});

/**
 * B-016 · As funções `SECURITY DEFINER`, e o que elas NÃO devolvem.
 *
 * Uma função que atravessa a RLS é uma porta. Estas cinco existem porque
 * respondem a perguntas que precedem ou atravessam o escopo — mas a superfície
 * de cada uma precisa ser mínima, e é isso que se fixa aqui.
 */
describe("funções que atravessam a RLS", () => {
  let h: Harness;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); }, 60_000);

  it("pertencem ao papel de plataforma, e não ao dono", async () => {
    const linhas = await h.owner<{ proname: string; dono: string }[]>`
      select p.proname, r.rolname as dono
        from pg_proc p
        join pg_roles r on r.oid = p.proowner
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
       order by p.proname`;
    // Com o dono submetido à RLS (0018), uma delas pertencendo a ele faria o
    // login recusar todo mundo e a sonda relatar "nenhuma organização ativa".
    // Inc 4.1: user_scopes_detail (0033) alimenta o seletor com nomes sem JOIN sob RLS.
    // Inc 5 Corte A: expire_automation_plans_due (0035) varre TTL 48h com BYPASSRLS via netops_admin.
    // Inc 5 Corte B: timeout_automation_executions_due (0042) varre timeout 30min com BYPASSRLS via netops_admin.
    // Aceitação PRD: purge_batfish_config_texts_due (0076/0078/0080/0081) e
    // listar_alvos_coleta_napalm (0082) — SECURITY DEFINER sob netops_owner,
    // SELECT só com GUC e current_user = netops_owner. migrate.ts não
    // transfere owner→admin; BYPASSRLS não é desejável.
    expect(linhas.map((l) => l.proname).sort()).toEqual([
      "admin_scan",
      "audit_event_identity",
      "expire_automation_plans_due",
      "list_rollback_intents_pendentes",
      "list_rollback_intents_sem_desfecho",
      "listar_alvos_coleta_napalm",
      "probe_scope",
      "purge_batfish_config_texts_due",
      "timeout_automation_executions_due",
      "user_scopes",
      "user_scopes_detail",
    ]);
    const porDono = Object.fromEntries(linhas.map((l) => [l.proname, l.dono]));
    const donosOwner = new Set(["purge_batfish_config_texts_due", "listar_alvos_coleta_napalm"]);
    expect(porDono["purge_batfish_config_texts_due"]).toBe("netops_owner");
    expect(porDono["listar_alvos_coleta_napalm"]).toBe("netops_owner");
    expect(linhas.filter((l) => !donosOwner.has(l.proname)).every((l) => l.dono === "netops_admin")).toBe(
      true,
    );
  });

  it("todas fixam `search_path`", async () => {
    const semSearchPath = await h.owner<{ proname: string }[]>`
      select p.proname from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and (p.proconfig is null
              or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`;
    // Sem `search_path` fixo, quem chama aponta a tabela para uma sua e a
    // função devolve o que ele quiser.
    expect(semSearchPath).toEqual([]);
  });

  it("`audit_event_identity` devolve id, hash e versão — e mais nada", async () => {
    const colunas = await h.owner<{ nome: string }[]>`
      select unnest(p.proargnames) as nome
        from pg_proc p where p.proname = 'audit_event_identity'`;
    const saida = colunas.map((c) => c.nome).filter((n) => n !== "p_event_ids");
    // Um hash não conta o que aconteceu; ele só permite dizer se o que chegou
    // agora é igual ao que chegou antes.
    expect(saida.sort()).toEqual(["event_id", "payload_hash", "payload_schema_version"]);
  });

  it("`audit_event_identity` não é executável por `PUBLIC`", async () => {
    const [r] = await h.owner<{ publico: boolean }[]>`
      select has_function_privilege('public', 'audit_event_identity(text[])', 'EXECUTE') as publico`;
    // Função `SECURITY DEFINER` aberta é porta que ninguém lembra de fechar.
    expect(r!.publico).toBe(false);
  });

  it("`timeout_automation_executions_due` não é executável por `PUBLIC`", async () => {
    const [r] = await h.owner<{ publico: boolean }[]>`
      select has_function_privilege('public', 'timeout_automation_executions_due()', 'EXECUTE') as publico`;
    expect(r!.publico).toBe(false);
  });

  it("a aplicação executa a função, mas continua sem LER a trilha de sistema", async () => {
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('secdef', 'secdef') returning id`;
    const [env] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org!.id}, 'prod', 'prod')
      returning id`;
    const evento = crypto.randomUUID();
    await h.admin`
      insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until,
         event_id, payload_hash, payload_schema_version)
      values (null, null, 'worker.identity_rejected', 'negado', 'c-secdef', 'infinity',
              ${evento}, ${"a".repeat(64)}, '1')`;

    const identidade = await h.app<{ event_id: string }[]>`
      select event_id from audit_event_identity(${[evento]})`;
    expect(identidade).toHaveLength(1);

    // E o conteúdo continua fora de alcance, como a 0015 decidiu.
    const conteudo = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org!.id}, true),
                      set_config('app.current_env', ${env!.id}, true)`;
      return tx<{ id: string }[]>`select id from audit_log where correlation_id = 'c-secdef'`;
    });
    expect(conteudo).toHaveLength(0);
  });
});
