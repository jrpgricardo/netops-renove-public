import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  startHarness,
  breakAuditWrites,
  restoreAuditWrites,
  type Harness,
} from "../support/containers.js";
import { withScope, ScopeMissingError } from "../../lib/scope/context.js";
import { auditedOperation, recordAudit } from "../../lib/audit/writer.js";
import { UndeclaredActionError } from "../../lib/audit/redact.js";
import { uuidV7 } from "../../lib/observability/correlation.js";

/**
 * Complementa T019 e T021 pelo caminho que a APLICAÇÃO percorre.
 *
 * Os testes por SQL direto provam que o PostgreSQL cumpre sua parte: RLS isola,
 * o trigger bloqueia, a transação reverte. Estes provam que `withScope` e
 * `auditedOperation` — as funções que as rotas vão chamar — usam essas
 * propriedades corretamente.
 *
 * A distinção não é acadêmica: os testes de SQL direto passariam mesmo se
 * `auditedOperation` gravasse a trilha fora da transação da operação.
 */
describe("withScope e auditedOperation contra banco real", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA: string, envB: string, userId: string;

  beforeAll(async () => {
    h = await startHarness();
    const mkOrg = async (slug: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${slug}, ${slug}) returning id`;
      return o!.id;
    };
    const mkEnv = async (org: string, slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug}) returning id`;
      return e!.id;
    };
    orgA = await mkOrg("org-a");
    orgB = await mkOrg("org-b");
    envA = await mkEnv(orgA, "prod");
    envB = await mkEnv(orgB, "prod");
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('dono','h') returning id`;
    userId = u!.id;

    for (const [org, env, alias] of [
      [orgA, envA, "cred-a"],
      [orgB, envB, "cred-b"],
    ] as const) {
      await h.admin`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
        values (${org}, ${env}, ${alias}, 'ssh_password', ${"netops/" + alias}, ${userId})`;
    }
  }, 180_000);

  afterAll(async () => h?.stop());

  describe("withScope", () => {
    it("fixa o par e devolve só o escopo pedido", async () => {
      const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
        tx<{ alias: string }[]>`select alias from credential`,
      );
      expect(rows.map((r) => r.alias)).toEqual(["cred-a"]);
    });

    it("recusa escopo incompleto ANTES de tocar o banco", async () => {
      await expect(
        withScope(h.app, { orgId: orgA, environmentId: "" }, async (tx) => tx`select 1`),
      ).rejects.toThrow(ScopeMissingError);
      await expect(
        withScope(h.app, { orgId: "", environmentId: envA }, async (tx) => tx`select 1`),
      ).rejects.toThrow(ScopeMissingError);
    });

    it("não vaza escopo para a transação seguinte na mesma conexão", async () => {
      await withScope(h.app, { orgId: orgB, environmentId: envB }, (tx) =>
        tx`select alias from credential`,
      );
      // set_local morre com a transação: sem escopo, a consulta seguinte é vazia.
      expect(await h.app`select alias from credential`).toEqual([]);
    });
  });

  describe("auditedOperation", () => {
    it("grava operação e registro juntos", async () => {
      const cid = uuidV7();
      await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
        auditedOperation(
          tx,
          { orgId: orgA, environmentId: envA },
          { action: "user.create", actorId: userId, correlationId: cid, params: { login: "ana", user_id: "u", senha: "hunter2" } },
          (t) => t`insert into app_user (login, password_hash) values ('ana','h')`,
        ),
      );
      const [row] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
        select params_masked from audit_log where correlation_id = ${cid}`;
      expect(row?.params_masked).toEqual({ login: "ana", user_id: "u" });
      const [u] = await h.admin<{ n: string }[]>`
        select count(*)::text as n from app_user where login='ana'`;
      expect(Number(u?.n)).toBe(1);
    });

    it("REVERTE a operação quando a gravação da trilha falha", async () => {
      await breakAuditWrites(h.admin);
      try {
        await expect(
          withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
            auditedOperation(
              tx,
              { orgId: orgA, environmentId: envA },
              { action: "user.create", actorId: userId, correlationId: uuidV7(), params: { login: "bruno", user_id: "u" } },
              (t) => t`insert into app_user (login, password_hash) values ('bruno','h')`,
            ),
          ),
        ).rejects.toThrow(/falha injetada/);
      } finally {
        await restoreAuditWrites(h.admin);
      }
      const [u] = await h.admin<{ n: string }[]>`
        select count(*)::text as n from app_user where login='bruno'`;
      expect(Number(u?.n)).toBe(0);
    });

    it("recusa ação não declarada em vez de gravar cru", async () => {
      await expect(
        withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
          recordAudit(
            tx,
            { orgId: orgA, environmentId: envA },
            { action: "acao.nao.declarada", outcome: "sucesso", actorId: userId, correlationId: uuidV7() },
          ),
        ),
      ).rejects.toThrow(UndeclaredActionError);
    });

    it("respeita o prazo de retenção da organização", async () => {
      await h.admin`update organization set retention_days = 400 where id = ${orgA}`;
      const cid = uuidV7();
      await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
        recordAudit(
          tx,
          { orgId: orgA, environmentId: envA },
          { action: "auth.logout", outcome: "sucesso", actorId: userId, correlationId: cid },
        ),
      );
      const [row] = await h.admin<{ dias: number }[]>`
        select extract(day from retention_until - occurred_at)::int as dias
        from audit_log where correlation_id = ${cid}`;
      expect(row?.dias).toBe(400);
      await h.admin`update organization set retention_days = 90 where id = ${orgA}`;
    });

    it("a trilha gravada por auditedOperation também respeita RLS", async () => {
      const rows = await withScope(h.app, { orgId: orgB, environmentId: envB }, (tx) =>
        tx<{ action: string }[]>`select action from audit_log`,
      );
      expect(rows).toEqual([]); // tudo o que gravamos foi em orgA
    });
  });
});
