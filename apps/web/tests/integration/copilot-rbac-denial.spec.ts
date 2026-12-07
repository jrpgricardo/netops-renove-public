import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { authorize } from "../../lib/api/guard.js";
import type { RequestContext } from "../../lib/api/session.js";
import { uuidV7 } from "../../lib/observability/correlation.js";
import type { Role } from "@netops/contracts";

/**
 * T612 · Negativa de RBAC para `copilot.query` (SR-002, SR-012).
 *
 * A matriz vigente (`rbac-matrix-4.md`) concede `copilot.query` a TODOS os
 * cinco perfis — não há papel real hoje sem a ação. O que este arquivo prova
 * é o MECANISMO que a rota `POST /api/copilot/query` (T622, já implementada)
 * usa: `authorize()` de `lib/api/guard.ts`, o mesmo
 * caminho que toda rota mutável já usa. Este teste valida o mecanismo de
 * autorização diretamente, independente da rota HTTP — continuará válido
 * se um perfil futuro (ou uma ação `copilot.*` mais estreita) não tiver
 * a permissão.
 *
 * SR-012: a negativa sobrevive à resposta — é DEVOLVIDA por `authorize`, não
 * lançada, então o rollback da transação de teste não leva o registro junto.
 */
describe("negativa de RBAC para copilot.query", () => {
  let h: Harness;
  let org: string, env: string, userId: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-rbac', 'copilot-rbac') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('sem-copilot-query', 'h') returning id`;
    userId = u!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const contexto = (role: Role, correlationId: string): RequestContext => ({
    sessionId: `sess-${correlationId}`,
    userId,
    orgId: org,
    environmentId: env,
    principal: { ok: true, userId, role, orgStatus: "ativa", unitRestriction: [] },
    correlationId,
  });

  it("um papel SEM `copilot.query` recebe 403 e a negativa fica na trilha (SR-012)", async () => {
    const cid = uuidV7();
    // Papel fabricado fora do union de `ROLES` — força o motor a negar por
    // `perfil_sem_permissao`, exatamente como negaria um perfil real do qual a
    // ação fosse retirada. `decide()` não confia em tipo, confia na matriz.
    const ctx = contexto("papel_sem_copilot_query" as Role, cid);

    const resposta = await withScope(h.app, { orgId: org, environmentId: env }, (tx) =>
      authorize(tx, ctx, "copilot.query"),
    );

    expect(resposta).not.toBeNull();
    expect(resposta!.status).toBe(403);
    // A recusa não descreve o recurso, só a ação tentada (SR-014).
    expect(await resposta!.json()).toEqual({ error: "acesso_negado" });

    const [linha] = await h.admin<
      { outcome: string; params_masked: Record<string, unknown>; target_id: string | null }[]
    >`
      select outcome, params_masked, target_id from audit_log
       where action = 'authz.denied' and correlation_id = ${cid}`;
    expect(linha).toBeDefined();
    expect(linha!.outcome).toBe("negado");
    expect(linha!.params_masked["action_attempted"]).toBe("copilot.query");
    expect(linha!.params_masked["reason"]).toBe("perfil_sem_permissao");
  });

  it("os CINCO perfis reais têm `copilot.query` hoje — nenhum é negado por este motivo (regressão da matriz 4)", async () => {
    for (const role of ["admin_plataforma", "gestor", "engenheiro", "analista_noc", "leitor"] as const) {
      const cid = uuidV7();
      const ctx = contexto(role, cid);
      const resposta = await withScope(h.app, { orgId: org, environmentId: env }, (tx) =>
        authorize(tx, ctx, "copilot.query"),
      );
      expect(resposta, `${role} foi negado`).toBeNull();
    }
  });

  it("ação `copilot.query` inexistente na matriz seria negada para todos — FR-009 continua valendo", async () => {
    for (const role of ["admin_plataforma", "gestor", "engenheiro", "analista_noc", "leitor"] as const) {
      const cid = uuidV7();
      const ctx = contexto(role, cid);
      const resposta = await withScope(h.app, { orgId: org, environmentId: env }, (tx) =>
        authorize(tx, ctx, "copilot.acao_inexistente"),
      );
      expect(resposta!.status).toBe(403);
    }
  });
});
