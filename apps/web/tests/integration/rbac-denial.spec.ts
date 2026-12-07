import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { auditedOperation } from "../../lib/audit/writer.js";
import { resolvePrincipal } from "../../lib/rbac/principal.js";
import { decide } from "../../lib/rbac/engine.js";
import { uuidV7 } from "../../lib/observability/correlation.js";

/**
 * T024 · Caso negativo de autorização (FR-009, SR-014).
 *
 * A negativa não revela o recurso: a mensagem é uma só, e o registro de
 * auditoria registra a tentativa sem descrever o alvo negado.
 */
describe("negativas de autorização", () => {
  let h: Harness;
  let org: string, env: string, leitorId: string;

  const tx = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    withScope(h.app, { orgId: org, environmentId: env }, fn);

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('leitor','h') returning id`;
    leitorId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${leitorId}, 'leitor')`;
  }, 180_000);

  afterAll(async () => h?.stop());

  it("Leitor recebendo negativa em ação de escrita", async () => {
    const p = await tx((t) => resolvePrincipal(t, leitorId, org, env));
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    const d = decide(p, "credential.create");
    expect(d.allowed).toBe(false);
  });

  it("a negativa é registrada e NÃO revela o recurso negado (SR-014)", async () => {
    const cid = uuidV7();
    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      auditedOperation(
        t,
        { orgId: org, environmentId: env },
        {
          action: "authz.denied",
          outcome: "negado",
          actorId: leitorId,
          correlationId: cid,
          // A mensagem levada à trilha descreve a AÇÃO tentada — nunca o alvo.
          params: { action_attempted: "credential.create", reason: "perfil_sem_permissao" },
        },
        (t2) => t2`select 1`,
      ),
    );
    const [row] = await h.admin<{ params_masked: Record<string, unknown>; target_id: string | null }[]>`
      select params_masked, target_id from audit_log where correlation_id = ${cid}`;
    expect(row?.params_masked["action_attempted"]).toBe("credential.create");
    expect(row?.target_id).toBeNull(); // nenhum identificador do recurso negado
  });

  it("ação desconhecida é negada para todos os perfis (FR-009)", () => {
    for (const role of ["admin_plataforma", "gestor", "engenheiro", "analista_noc", "leitor"] as const) {
      expect(decide({ role, unitRestriction: [] }, "acao.inexistente").allowed).toBe(false);
    }
  });
});
