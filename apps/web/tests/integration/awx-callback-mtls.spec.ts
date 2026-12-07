import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { startHarness, type Harness } from "../support/containers.js";
import { anexarIdentidade } from "@/lib/identity/mtls-context.js";

/**
 * T932 · Callback AWX com mTLS + claim reais (D-5-B-09 A, ADR-0030).
 * Sem Compose AWX — só a rota interna contra PostgreSQL do harness.
 */
describe("POST /api/internal/automacao/awx/callback (mTLS)", () => {
  let h: Harness;
  let POST: (r: Request) => Promise<Response>;
  let org: string, env: string;
  let criador: string, executor: string;
  let planId: string, playbookId: string, executionId: string;
  let assinarClaim: (corpo: Record<string, unknown>) => string;

  const DN = "CN=awx-callback,O=NetOps";
  const IMPRESSAO = "a".repeat(64);
  const AUD_WORKER = "netops-worker:inst-teste";
  const AUD_AWX = "netops-awx:callback-teste";
  const b64url = (b: Buffer | string) => Buffer.from(b as never).toString("base64url");

  const pedir = (
    corpo: unknown,
    identidade: { subjectDn: string; fingerprintSha256: string } | null,
    claim?: string,
  ) => {
    const req = new Request("https://web:3443/api/internal/automacao/awx/callback", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(claim ? { "x-service-claim": claim } : {}),
      },
      body: JSON.stringify(corpo),
    });
    if (identidade) anexarIdentidade(req, identidade);
    return POST(req);
  };

  const claimComEscopo = (overrides: Record<string, unknown> = {}) => {
    const agora = Math.floor(Date.now() / 1000);
    return assinarClaim({
      iss: "netops-web",
      aud: AUD_AWX,
      sub: "awx-callback",
      actions: ["awx.callback"],
      purpose: "awx_callback",
      execution_id: executionId,
      scope: { org_id: org, environment_id: env },
      correlation_id: "c-awx-cb",
      jti: `j-${Math.random()}`,
      iat: agora,
      nbf: agora - 60,
      exp: agora + 2100,
      ...overrides,
    });
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const par = generateKeyPairSync("ed25519");
    const cru = par.publicKey.export({ format: "der", type: "spki" }).subarray(12);
    const dirChaves = mkdtempSync(join(tmpdir(), "awx-claim-"));
    writeFileSync(join(dirChaves, "netops-claim.v1.pub"), `${cru.toString("base64")}\n`);
    process.env.CLAIM_KEYS_DIR = dirChaves;
    // Opção A: audiências distintas — worker ≠ callback.
    process.env.CLAIM_AUDIENCE = AUD_WORKER;
    process.env.AWX_CALLBACK_CLAIM_AUDIENCE = AUD_AWX;

    assinarClaim = (corpo) => {
      const cabecalho = { alg: "EdDSA", typ: "JWT", kid: "netops-claim:v1" };
      const assinado = `${b64url(JSON.stringify(cabecalho))}.${b64url(JSON.stringify(corpo))}`;
      return `${assinado}.${b64url(sign(null, Buffer.from(assinado, "utf8"), par.privateKey))}`;
    };

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('awx-cb', 'awx-cb') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('criador-awx@t', 'h') returning id`;
    criador = c!.id;
    const [x] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('executor-awx@t', 'h') returning id`;
    executor = x!.id;

    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('awx-callback', ${DN}, ${IMPRESSAO}, array['awx.callback'], 'ativa')`;
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('awx-sem-acao', ${"CN=awx-other,O=NetOps"}, ${"b".repeat(64)}, array['audit.ingest'], 'ativa')`;

    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version, active)
      values (
        ${org}, ${env}, 'vlan-piloto', 'VLAN', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'tmpl-1', ${criador}, 1, true
      ) returning id`;
    playbookId = pb!.id;

    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash)
      values (
        ${org}, ${env}, ${criador}, 'em_execucao', 'piloto',
        ${h.admin.json({
          target: "r1", action: "Propor: vlan", parameters: {},
          impact_summary: "x", estimated_risk: "medium",
        })},
        ${h.admin.json({ target: "r1" })}, 0, false, 'hash-awx-cb'
      ) returning id`;
    planId = plan!.id;

    const [ex] = await h.admin<{ id: string }[]>`
      insert into automation_execution
        (org_id, environment_id, plan_id, playbook_id, status, awx_job_id,
         correlation_id, requested_by, executed_by, started_at)
      values (
        ${org}, ${env}, ${planId}, ${playbookId}, 'em_execucao', 'job-100',
        'corr-awx-cb', ${criador}, ${executor}, now()
      ) returning id`;
    executionId = ex!.id;

    ({ POST } = await import("@/app/api/internal/automacao/awx/callback/route.js"));
  }, 300_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("sem identidade de socket: 401 canal_nao_autenticado", async () => {
    const r = await pedir(
      { execution_id: executionId, awx_job_id: "job-100", status: "sucesso" },
      null,
      claimComEscopo(),
    );
    expect(r.status).toBe(401);
    await expect(r.json()).resolves.toEqual({ error: "canal_nao_autenticado" });
  });

  it("identidade sem awx.callback: 403", async () => {
    const r = await pedir(
      { execution_id: executionId, awx_job_id: "job-100", status: "sucesso" },
      { subjectDn: "CN=awx-other,O=NetOps", fingerprintSha256: "b".repeat(64) },
      claimComEscopo(),
    );
    expect(r.status).toBe(403);
  });

  it("aceita callback e ignora org_id do corpo (escopo da claim)", async () => {
    const r = await pedir(
      {
        execution_id: executionId,
        awx_job_id: "job-100",
        status: "sucesso",
        org_id: "org-atacante-ignorado",
      },
      { subjectDn: DN, fingerprintSha256: IMPRESSAO },
      claimComEscopo(),
    );
    expect(r.status).toBe(204);

    const [exec] = await h.admin<{ status: string; awx_job_id: string }[]>`
      select status, awx_job_id from automation_execution where id = ${executionId}`;
    expect(exec).toEqual({ status: "sucesso", awx_job_id: "job-100" });

    const [plano] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${planId}`;
    expect(plano!.status).toBe("executado");

    const [audit] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'automation.execution.completed'
         and target_id = ${executionId}
       order by occurred_at desc limit 1`;
    expect(audit).toBeDefined();
    expect(JSON.stringify(audit!.params_masked)).not.toContain("org-atacante-ignorado");
  });

  it("Opção A: claim worker (sem purpose) é rejeitada", async () => {
    const r = await pedir(
      { execution_id: executionId, awx_job_id: "job-100", status: "sucesso" },
      { subjectDn: DN, fingerprintSha256: IMPRESSAO },
      claimComEscopo({ purpose: undefined, execution_id: undefined, aud: AUD_WORKER, exp: Math.floor(Date.now() / 1000) + 30 }),
    );
    expect(r.status).toBeGreaterThanOrEqual(401);
    expect(r.status).toBeLessThan(500);
  });

  it("Opção A: execution_id divergente é rejeitado", async () => {
    const r = await pedir(
      { execution_id: executionId, awx_job_id: "job-100", status: "sucesso" },
      { subjectDn: DN, fingerprintSha256: IMPRESSAO },
      claimComEscopo({ execution_id: "00000000-0000-4000-8000-000000000099" }),
    );
    expect(r.status).toBeGreaterThanOrEqual(401);
    expect(r.status).toBeLessThan(500);
  });
});
