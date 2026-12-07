import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { auditedOperation } from "../../lib/audit/writer.js";
import { resolvePrincipal } from "../../lib/rbac/principal.js";
import { decide } from "../../lib/rbac/engine.js";
import { uuidV7 } from "../../lib/observability/correlation.js";
import { ROLES, type Action, type Role } from "@netops/contracts";

/**
 * T473 · Negativas de RBAC das ações do Incremento 2.
 * Expectativas lidas da matriz especificada (rbac-matrix-2.md), não do código.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const MATRIZ = join(RAIZ, "specs/002-cadastro-validacao-dispositivos/contracts/rbac-matrix-2.md");

const ACOES_2 = [
  "destination.read",
  "destination.manage",
  "device.read",
  "device.create",
  "device.update",
  "device.archive",
  "device.validate",
  "device.raw_output.read",
  "device.host_identity.confirm",
] as const satisfies readonly Action[];

function lerPermitidos(): Map<string, Set<Role>> {
  const mapa = new Map<string, Set<Role>>();
  for (const linha of readFileSync(MATRIZ, "utf8").split("\n")) {
    if (!linha.startsWith("|")) continue;
    const partes = linha.split("|").slice(1, -1);
    if (partes.length < 6) continue;
    const acao = /`([a-z_]+(?:\.[a-z_]+)+)`/.exec(partes[0] ?? "")?.[1];
    if (!acao) continue;
    const permitidos = new Set<Role>();
    partes.slice(1, 6).forEach((celula, i) => {
      if (celula.trim() === "✔") permitidos.add(ROLES[i]!);
    });
    mapa.set(acao, permitidos);
  }
  return mapa;
}

const PERMITIDOS = lerPermitidos();

const CELULAS = ACOES_2.flatMap((acao) =>
  ROLES.map((role) => ({ acao, role, permitido: PERMITIDOS.get(acao)?.has(role) ?? false })),
);

describe("negativas de RBAC das ações do Incremento 2", () => {
  let h: Harness;
  let org: string, env: string;
  const usuarios = new Map<Role, string>();

  const tx = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    withScope(h.app, { orgId: org, environmentId: env }, fn);

  beforeAll(async () => {
    h = await startHarness();
    const sufixo = Math.random().toString(36).slice(2, 8);
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org-2', ${`org-2-${sufixo}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod',${`prod-${sufixo}`}) returning id`;
    env = e!.id;

    for (const role of ROLES) {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${`${role}-${sufixo}`}, 'h') returning id`;
      usuarios.set(role, u!.id);
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${env}, ${u!.id}, ${role})`;
    }
  }, 180_000);

  afterAll(async () => h?.stop());

  it("a matriz foi lida — sem vacuidade", () => {
    expect(PERMITIDOS.size).toBeGreaterThanOrEqual(ACOES_2.length);
    for (const acao of ACOES_2) expect(PERMITIDOS.has(acao), `${acao} ausente`).toBe(true);
    expect(CELULAS.filter((c) => !c.permitido).length).toBeGreaterThan(0);
  });

  it.each(CELULAS)("$acao para $role: matriz diz $permitido", async ({ acao, role, permitido }) => {
    const p = await tx((t) => resolvePrincipal(t, usuarios.get(role)!, org, env));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(decide(p, acao).allowed).toBe(permitido);
  });

  it("device.host_identity.confirm não vem de carona com device.read", async () => {
    const p = await tx((t) => resolvePrincipal(t, usuarios.get("gestor")!, org, env));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(decide(p, "device.read").allowed).toBe(true);
    expect(decide(p, "device.host_identity.confirm").allowed).toBe(false);
  });

  it("gestor negado em confirm-host-identity deixa trilha cega", async () => {
    const cid = uuidV7();
    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      auditedOperation(
        t,
        { orgId: org, environmentId: env },
        {
          action: "authz.denied",
          outcome: "negado",
          actorId: usuarios.get("gestor")!,
          correlationId: cid,
          params: {
            action_attempted: "device.host_identity.confirm",
            reason: "perfil_sem_permissao",
          },
        },
        (t2) => t2`select 1`,
      ),
    );
    const [row] = await h.admin<{ params_masked: Record<string, unknown>; target_id: string | null }[]>`
      select params_masked, target_id from audit_log where correlation_id = ${cid}`;
    expect(row?.params_masked["action_attempted"]).toBe("device.host_identity.confirm");
    expect(row?.target_id).toBeNull();
  });
});
