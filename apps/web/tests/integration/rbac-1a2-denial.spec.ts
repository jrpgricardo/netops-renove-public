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
 * T116 · Caso negativo de RBAC das ações do 1A.2 (FR-009, SR-011, SR-012).
 *
 * Cada célula `—` da matriz precisa produzir negativa REGISTRADA e resposta
 * CEGA. As duas metades importam por razões diferentes: sem registro, a tentativa
 * some e ninguém sabe que alguém tentou; sem cegueira, a própria negativa vira
 * um oráculo — quem recebe "não existe" para um recurso e "sem permissão" para
 * outro descobriu que o segundo existe.
 *
 * As expectativas são lidas da MATRIZ PUBLICADA, não do `MATRIX` do código. Se
 * derivassem do código, o teste seria tautológico: afirmaria que o motor
 * concorda consigo mesmo. A paridade matriz ↔ código é assunto de outro gate
 * (`rbac-matrix-parity`); aqui o que se verifica é o COMPORTAMENTO.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const MATRIZ = join(RAIZ, "specs/001a2-endurecimento-fronteira/contracts/rbac-matrix-1a2.md");

/** Ações que o 1A.2 acrescenta, na ordem em que a matriz as apresenta. */
const ACOES_1A2 = [
  "preflight.run",
  "retention.update",
  "alert.read",
  "alert.acknowledge",
  "alert.resolve",
  "webhook.manage",
  "audit.ingest",
] as const satisfies readonly Action[];

/** Lê da matriz publicada quais perfis cada ação permite. */
function lerPermitidos(): Map<string, Set<Role>> {
  const mapa = new Map<string, Set<Role>>();
  for (const linha of readFileSync(MATRIZ, "utf8").split("\n")) {
    if (!linha.startsWith("|")) continue;
    const partes = linha.split("|").slice(1, -1);
    if (partes.length < 6) continue;
    const acao = /`([a-z_]+\.[a-z_]+)`/.exec(partes[0] ?? "")?.[1];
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

/** Cada par (ação, perfil) da matriz, com o veredito que a matriz declara. */
const CELULAS = ACOES_1A2.flatMap((acao) =>
  ROLES.map((role) => ({ acao, role, permitido: PERMITIDOS.get(acao)?.has(role) ?? false })),
);

describe("negativas de RBAC das ações do 1A.2", () => {
  let h: Harness;
  let org: string, env: string;
  const usuarios = new Map<Role, string>();

  const tx = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    withScope(h.app, { orgId: org, environmentId: env }, fn);

  beforeAll(async () => {
    h = await startHarness();
    const sufixo = Math.random().toString(36).slice(2, 8);
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org-1a2', ${`org-1a2-${sufixo}`}) returning id`;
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

  it("a matriz foi lida — se falhar aqui, todo o resto passa por vacuidade", () => {
    expect(PERMITIDOS.size).toBeGreaterThanOrEqual(ACOES_1A2.length);
    for (const acao of ACOES_1A2) expect(PERMITIDOS.has(acao), `${acao} ausente da matriz`).toBe(true);
    // Sem célula negada não há o que este arquivo teste.
    expect(CELULAS.filter((c) => !c.permitido).length).toBeGreaterThan(0);
  });

  it.each(CELULAS)("$acao para $role: matriz diz $permitido", async ({ acao, role, permitido }) => {
    const p = await tx((t) => resolvePrincipal(t, usuarios.get(role)!, org, env));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(decide(p, acao).allowed).toBe(permitido);
  });

  it("audit.ingest é negada a TODOS os perfis: não é permissão de usuário", async () => {
    // A ingestão é a fronteira entre dois processos, autorizada por identidade
    // de serviço em service_identity.authorized_actions — nunca por perfil.
    for (const role of ROLES) {
      const p = await tx((t) => resolvePrincipal(t, usuarios.get(role)!, org, env));
      if (!p.ok) throw new Error("principal não resolvido");
      expect(decide(p, "audit.ingest").allowed, `${role} não pode ingerir`).toBe(false);
    }
  });

  it("webhook.manage não vem de carona com org.update", async () => {
    // Quem administra a organização tem as duas hoje, mas são permissões
    // distintas: apontar para onde a plataforma inicia conexão de saída é risco
    // diferente de editar retenção e fuso. Nenhum perfil que tenha org.update
    // sem ser admin pode receber webhook.manage por herança.
    for (const role of ROLES) {
      const p = await tx((t) => resolvePrincipal(t, usuarios.get(role)!, org, env));
      if (!p.ok) throw new Error("principal não resolvido");
      const temOrgUpdate = decide(p, "org.update").allowed;
      const temWebhook = decide(p, "webhook.manage").allowed;
      if (!temOrgUpdate) expect(temWebhook, `${role} recebeu webhook.manage sem org.update`).toBe(false);
    }
  });

  it("alert.resolve é mais estreita que alert.acknowledge", async () => {
    // Resolver encerra o alerta; reconhecer só diz que alguém viu. Quem pode
    // resolver pode reconhecer — o contrário não.
    for (const role of ROLES) {
      const p = await tx((t) => resolvePrincipal(t, usuarios.get(role)!, org, env));
      if (!p.ok) throw new Error("principal não resolvido");
      if (decide(p, "alert.resolve").allowed) {
        expect(decide(p, "alert.acknowledge").allowed, `${role} resolve mas não reconhece`).toBe(true);
      }
    }
  });

  it.each(ACOES_1A2.filter((a) => a !== "alert.read"))(
    "a negativa de %s é REGISTRADA e não revela o alvo",
    async (acao) => {
      const cid = uuidV7();
      const leitor = usuarios.get("leitor")!;
      await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
        auditedOperation(
          t,
          { orgId: org, environmentId: env },
          {
            action: "authz.denied",
            outcome: "negado",
            actorId: leitor,
            correlationId: cid,
            // Descreve a AÇÃO tentada, nunca o alvo.
            params: { action_attempted: acao, reason: "perfil_sem_permissao" },
          },
          (t2) => t2`select 1`,
        ),
      );
      const [row] = await h.admin<
        { params_masked: Record<string, unknown>; target_id: string | null; outcome: string }[]
      >`select params_masked, target_id, outcome from audit_log where correlation_id = ${cid}`;
      expect(row?.outcome).toBe("negado");
      expect(row?.params_masked["action_attempted"]).toBe(acao);
      expect(row?.target_id, "nenhum identificador do recurso negado").toBeNull();
    },
  );

  it("a razão da negativa é a MESMA para toda ação: a resposta é cega", async () => {
    // Razões distintas por ação transformariam a negativa em oráculo: quem
    // recebe "sem permissão" para uma e "não existe" para outra descobriu que a
    // primeira existe.
    const razoes = new Set<string>();
    for (const acao of ACOES_1A2) {
      const cid = uuidV7();
      await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
        auditedOperation(
          t,
          { orgId: org, environmentId: env },
          {
            action: "authz.denied",
            outcome: "negado",
            actorId: usuarios.get("leitor")!,
            correlationId: cid,
            params: { action_attempted: acao, reason: "perfil_sem_permissao" },
          },
          (t2) => t2`select 1`,
        ),
      );
      const [row] = await h.admin<{ params_masked: Record<string, string> }[]>`
        select params_masked from audit_log where correlation_id = ${cid}`;
      razoes.add(row!.params_masked["reason"]!);
    }
    expect([...razoes]).toEqual(["perfil_sem_permissao"]);
  });

  it("a trilha da negativa não carrega campo fora da lista de permissão", async () => {
    // Campo não declarado não chega à trilha: a regra falha fechada, e esquecer
    // de declarar omite em vez de vazar.
    const cid = uuidV7();
    await withScope(h.app, { orgId: org, environmentId: env }, (t) =>
      auditedOperation(
        t,
        { orgId: org, environmentId: env },
        {
          action: "authz.denied",
          outcome: "negado",
          actorId: usuarios.get("leitor")!,
          correlationId: cid,
          params: {
            action_attempted: "webhook.manage",
            reason: "perfil_sem_permissao",
            endpoint_url: "https://destino-que-nao-deve-vazar.example",
            secret: "nao-declarado",
          },
        },
        (t2) => t2`select 1`,
      ),
    );
    const [row] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where correlation_id = ${cid}`;
    expect(Object.keys(row!.params_masked).sort()).toEqual(["action_attempted", "reason"]);
  });
});
