import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  arquivarConector,
  atualizarConector,
  buscarConector,
  historicoDeVerificacoes,
  listarConectores,
  registrarConector,
} from "@/lib/connectors/registry.js";

/**
 * T322 · Registro de conectores contra o banco real (FR-027, FR-047).
 *
 * O que só aqui se prova: a operação e o registro na trilha caem na MESMA
 * transação, o arquivamento preserva o histórico, e a credencial de outro
 * ambiente é recusada pelo BANCO — não por um `where` que alguém pode esquecer.
 */
describe("registro de conectores", () => {
  let h: Harness;
  let org: string, env: string, envB: string, usuario: string, credencial: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  let seq = 0;
  const cid = () => `reg-${++seq}`;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Registro', 'registro') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [e2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'lab', 'lab') returning id`;
    envB = e2!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('reg@test', 'h') returning id`;
    usuario = u!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-reg', 'api_token', ${`org/${org}/env/${env}/credential/cred-reg`}, ${usuario})
      returning id`;
    credencial = c!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const registrar = (url: string, kind: "nautobot" | "oxidized" = "nautobot") =>
    comEscopo((tx) =>
      registrarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), {
        kind, baseUrl: url, credentialId: credencial, timeoutMs: 5_000,
      }),
    );

  it("registra e grava o evento na MESMA transação", async () => {
    const correlacao = "reg-evento";
    const conector = await comEscopo((tx) =>
      registrarConector(tx, { orgId: org, environmentId: env }, usuario, correlacao, {
        kind: "nautobot", baseUrl: "https://n1.cliente.test", credentialId: credencial,
        timeoutMs: 5_000,
      }),
    );
    expect(conector.status).toBe("ativo");

    const [ev] = await h.admin<{ action: string; params_masked: Record<string, unknown> }[]>`
      select action, params_masked from audit_log where correlation_id = ${correlacao}`;
    expect(ev!.action).toBe("connector.create");
    // `host` e não `base_url`: o host identifica o conector, enquanto caminho e
    // query podem carregar informação que ninguém pretendeu registrar. É o que
    // a lista de permissão declara, e o que ela não declara é OMITIDO — foi
    // assim que este teste pegou o campo errado no código.
    expect(ev!.params_masked).toEqual({
      connector_id: conector.id,
      kind: "nautobot",
      host: "n1.cliente.test",
      credential_id: credencial,
    });
  });

  it("falha ao gravar a trilha REVERTE o registro", async () => {
    await h.owner`revoke insert on audit_log from netops_app`;
    try {
      await expect(registrar("https://revertido.cliente.test")).rejects.toThrow();
      const achado = await comEscopo(
        (tx) => tx`select 1 from connector where base_url = 'https://revertido.cliente.test'`,
      );
      // Um conector gravado sem evento não prova que alguém o registrou.
      expect(achado).toHaveLength(0);
    } finally {
      await h.owner`grant insert on audit_log to netops_app`;
    }
  });

  it("recusa endereço com credencial embutida ANTES do banco", async () => {
    await expect(registrar("https://u:s@embutida.cliente.test")).rejects.toMatchObject({
      motivo: "credencial_embutida",
    });
  });

  it("o BANCO recusa credencial de OUTRO ambiente", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${envB}, 'cred-lab', 'api_token', 'p/lab', ${usuario}) returning id`;
    await expect(
      comEscopo((tx) =>
        registrarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), {
          kind: "oxidized", baseUrl: "https://ox.cliente.test", credentialId: outra!.id,
          timeoutMs: 5_000,
        }),
      ),
    ).rejects.toThrow();
  });

  it("atualiza e registra; endereço inválido continua recusado", async () => {
    const c = await registrar("https://muda.cliente.test");
    const atualizado = await comEscopo((tx) =>
      atualizarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), c.id, {
        baseUrl: "https://mudou.cliente.test", timeoutMs: 9_000,
      }),
    );
    expect(atualizado).toMatchObject({ baseUrl: "https://mudou.cliente.test", timeoutMs: 9_000 });

    await expect(
      comEscopo((tx) =>
        atualizarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), c.id, {
          baseUrl: "https://u:s@x.cliente.test",
        }),
      ),
    ).rejects.toMatchObject({ motivo: "credencial_embutida" });
  });

  it("atualizar conector inexistente devolve nulo, não erro", async () => {
    const r = await comEscopo((tx) =>
      atualizarConector(tx, { orgId: org, environmentId: env }, usuario, cid(),
        "00000000-0000-0000-0000-000000000000", { timeoutMs: 1_000 }),
    );
    expect(r).toBeNull();
  });

  it("arquiva sem apagar, e o histórico sobrevive", async () => {
    const c = await registrar("https://arquiva.cliente.test");
    await h.admin`
      insert into connector_check
        (org_id, environment_id, connector_id, state, duration_ms, correlation_id, retention_until)
      values (${org}, ${env}, ${c.id}, 'disponivel', 10, 'hist-1', now() + interval '90 days')`;

    expect(await comEscopo((tx) =>
      arquivarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), c.id))).toBe(true);

    const depois = await comEscopo((tx) => buscarConector(tx, c.id));
    expect(depois!.status).toBe("arquivado");
    // O registro continua existindo: o histórico aponta para ele, e é ele que
    // alguém consulta depois do incidente.
    expect(await comEscopo((tx) => historicoDeVerificacoes(tx, c.id))).toHaveLength(1);

    // Arquivar de novo não é operação: já está arquivado.
    expect(await comEscopo((tx) =>
      arquivarConector(tx, { orgId: org, environmentId: env }, usuario, cid(), c.id))).toBe(false);
  });

  it("a listagem esconde arquivados por padrão, e os inclui quando pedido", async () => {
    const ativos = await comEscopo((tx) => listarConectores(tx));
    const todos = await comEscopo((tx) => listarConectores(tx, true));
    expect(ativos.every((c) => c.status === "ativo")).toBe(true);
    expect(todos.length).toBeGreaterThan(ativos.length);
  });

  it("a APLICAÇÃO não apaga conector nem resultado de verificação", async () => {
    // Sem `DELETE` concedido (0021): apagar levaria junto a prova de que o
    // conector esteve fora.
    await expect(comEscopo((tx) => tx`delete from connector`)).rejects.toThrow();
    await expect(comEscopo((tx) => tx`delete from connector_check`)).rejects.toThrow();
  });

  it("buscar conector inexistente devolve nulo", async () => {
    expect(await comEscopo((tx) =>
      buscarConector(tx, "00000000-0000-0000-0000-000000000000"))).toBeNull();
  });
});
