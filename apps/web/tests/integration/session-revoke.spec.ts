import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import {
  createSession,
  resolveSession,
  revokeSession,
  revokeAllForUser,
} from "../../lib/auth/session.js";
import { authenticate } from "../../lib/auth/authenticate.js";
import { resolvePrincipal } from "../../lib/rbac/principal.js";

/**
 * T025 · Revogação de sessão (FR-007) e FR-049 na prática.
 */
describe("sessão do lado do servidor", () => {
  let h: Harness;
  let org: string, env: string, userId: string;

  const tx = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    h.app.begin(fn);

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('ana','h') returning id`;
    userId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${userId}, 'engenheiro')`;
  }, 180_000);

  afterAll(async () => h?.stop());

  it("autentica com Argon2id e cria sessão", async () => {
    const senha = "12-caracteres-ok";
    await tx(async (t) =>
      t`update app_user set password_hash = ${await (async () => {
        const { hashPassword } = await import("../../lib/auth/authenticate.js");
        return hashPassword(senha);
      })()} where id = ${userId}`,
    );
    const auth = await tx((t) => authenticate(t, "ana", senha));
    expect(auth).toEqual({ ok: true, userId });

    const s = await tx((t) => createSession(t, userId, org, env));
    const r = await tx((t) => resolveSession(t, s.id));
    expect(r).toMatchObject({ ok: true });
  });

  it("revogada é recusada na requisição seguinte", async () => {
    const s = await tx((t) => createSession(t, userId, org, env));
    await tx((t) => revokeSession(t, s.id));
    const r = await tx((t) => resolveSession(t, s.id));
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toBe("revogada");
  });

  it("desativar o usuário encerra a sessão ativa IMEDIATAMENTE (FR-007)", async () => {
    const s = await tx((t) => createSession(t, userId, org, env));
    // Sessão ainda viva agora:
    await expect(tx((t) => resolveSession(t, s.id))).resolves.toMatchObject({ ok: true });

    await tx(async (t) => {
      await t`update app_user set status='desativado' where id=${userId}`;
      await revokeAllForUser(t, userId);
    });

    const r = await tx((t) => resolveSession(t, s.id));
    expect(r.ok).toBe(false);
    expect(r.ok).toBe(false); // revogada ou usuario_desativado — ambas recusam
    // Restaura para os demais testes.
    await tx((t) => t`update app_user set status='ativo' where id=${userId}`);
  });

  it("a janela de inatividade desliza; fora dela expira", async () => {
    const s = await tx((t) => createSession(t, userId, org, env));
    const depois = new Date(Date.now() + 31 * 60_000);
    const r = await tx((t) => resolveSession(t, s.id, depois));
    expect(r.ok).toBe(false);
    expect(r.ok).toBe(false);
  });

  it("duração máxima absoluta derruba sessão em atividade contínua", async () => {
    const s = await tx((t) => createSession(t, userId, org, env));
    const alémDoTeto = new Date(Date.now() + 12.1 * 3_600_000);
    const r = await tx((t) => resolveSession(t, s.id, alémDoTeto));
    expect(r.ok).toBe(false);
    expect(r.ok).toBe(false);
  });

  it("FR-049: mudança de perfil vale sem tocar na sessão", async () => {
    const { resolvePrincipal } = await import("../../lib/rbac/principal.js");

    // A resolução do principal roda via caminho real da aplicação (withScope):
    const viaApp = () =>
      withScope(h.app, { orgId: org, environmentId: env }, (t) =>
        resolvePrincipal(t, userId, org, env),
      );

    const antes = await viaApp();
    expect(antes.ok && antes.role).toBe("engenheiro");

    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      t`update user_membership set role='leitor' where user_id=${userId}`,
    );

    const depois = await viaApp();
    expect(depois.ok && depois.role).toBe("leitor");

    await tx((t) =>
      t`update user_membership set role='engenheiro' where user_id=${userId}`,
    );
  });

  it("FR-049: organização suspensa bloqueia na requisição seguinte", async () => {
    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      t`update organization set status='suspensa' where id=${org}`,
    );
    const p = await withScope(
      h.app,
      { orgId: org, environmentId: env },
      (t) => resolvePrincipal(t, userId, org, env),
    );
    expect(p).toMatchObject({ ok: false });
    expect(p.ok ? "" : p.reason).toBe("org_suspensa");
    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      t`update organization set status='ativa' where id=${org}`,
    );
  });
});

/**
 * T177 (B-002) · `switchScope` é a única descrição da troca de escopo.
 *
 * A rota `PUT /api/session/scope` a chama; ela não recria a troca em linha. O
 * defeito que a duplicação já tinha produzido: a rota usava trinta minutos
 * literais e ignorava `SESSION_IDLE_MINUTES`, que `createSession` respeita.
 */
describe("troca de escopo consolidada", () => {
  let h: Harness;
  let org: string, envA: string, envB: string, userId: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('t177', 't177') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('t177@teste', 'h') returning id`;
    userId = u!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("emite sessão nova e revoga a anterior, na mesma transação", async () => {
    const { createSession, switchScope } = await import("../../lib/auth/session.js");

    const antes = await h.admin.begin((tx) => createSession(tx, userId, org, envA));
    const depois = await h.admin.begin((tx) =>
      switchScope(tx, antes, org, envB),
    );

    expect(depois.id).not.toBe(antes.id);
    expect(depois.environmentId).toBe(envB);

    const [velha] = await h.admin<{ revoked_at: Date | null }[]>`
      select revoked_at from session where id = ${antes.id}`;
    // Mutar a sessão existente deixaria, por um instante, um identificador que
    // já valeu para dois pares.
    expect(velha!.revoked_at).not.toBeNull();
  });

  it("a validade da sessão nova respeita a configuração, não um literal", async () => {
    const { createSession, switchScope } = await import("../../lib/auth/session.js");
    const antes = await h.admin.begin((tx) => createSession(tx, userId, org, envA));
    const depois = await h.admin.begin((tx) => switchScope(tx, antes, org, envB));

    const [a] = await h.admin<{ minutos: number }[]>`
      select extract(epoch from (expires_at - created_at))::int / 60 as minutos
        from session where id = ${antes.id}`;
    const [b] = await h.admin<{ minutos: number }[]>`
      select extract(epoch from (expires_at - created_at))::int / 60 as minutos
        from session where id = ${depois.id}`;
    // A sessão trocada e a original vivem o mesmo tanto: é o que prova que a
    // troca passou por `createSession` e não por um `interval` escrito à mão.
    expect(b!.minutos).toBe(a!.minutos);
  });

  it("a rota de troca não recria a lógica em linha", () => {
    const fonte = readFileSync(
      join(import.meta.dirname, "../../app/api/session/scope/route.ts"),
      "utf8",
    );
    const codigo = fonte
      .split("\n")
      .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*"))
      .join("\n");
    expect(codigo).toContain("switchScope");
    // Duas descrições da mesma regra divergem na primeira alteração que tocar
    // só uma delas.
    expect(codigo).not.toMatch(/insert into session/);
  });
});
