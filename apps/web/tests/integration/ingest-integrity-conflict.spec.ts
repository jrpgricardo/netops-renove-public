import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { anexarIdentidade } from "@/lib/identity/mtls-context.js";
import { payloadHash } from "@/lib/audit/canonical.js";

/**
 * T145/T183/T184/T186 · O endpoint de ingestão, ponta a ponta (FR-019, FR-021).
 *
 * Exercita a rota real contra PostgreSQL real. O que se prova aqui e em lugar
 * nenhum mais: os desfechos HTTP e o fato de que **nenhum evento do lote é
 * gravado** quando o lote é recusado. Gravação parcial deixaria o worker sem
 * saber o que remover da fila, e o reenvio produziria duplicata numa trilha que
 * não permite apagar.
 */
describe("POST /api/internal/audit-ingest", () => {
  let h: Harness;
  let POST: (r: Request) => Promise<Response>;

  const DN = "CN=worker-1,O=NetOps";
  const IMPRESSAO = "c".repeat(64);

  const evento = (over: Record<string, unknown> = {}) => {
    const base = {
      event_id: `01a04da9-0000-7000-8000-${String(Math.floor(Math.random() * 1e12)).padStart(12, "0")}`,
      payload_schema_version: 1,
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      correlation_id: "c-ingest",
      params_masked: { reason: "impressao_divergente", subject_dn: "CN=x" },
      ...over,
    };
    return { ...base, payload_hash: payloadHash(base) };
  };

  const pedir = (corpo: unknown, identidade: { subjectDn: string; fingerprintSha256: string } | null) => {
    const req = new Request("https://web:3443/api/internal/audit-ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (identidade) anexarIdentidade(req, identidade);
    return POST(req);
  };

  const contar = async () => {
    const [l] = await h.admin<{ count: string }[]>`select count(*) from audit_log`;
    return Number(l!.count);
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('worker-1', ${DN}, ${IMPRESSAO}, array['audit.ingest'], 'ativa')`;
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('worker-sem-permissao', ${"CN=worker-2,O=NetOps"}, ${"d".repeat(64)}, array['preflight.run'], 'ativa')`;

    ({ POST } = await import("@/app/api/internal/audit-ingest/route.js"));
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("sem identidade de socket: 401 — a rota não existe fora do canal mTLS", async () => {
    const r = await pedir({ events: [evento()] }, null);
    expect(r.status).toBe(401);
    await expect(r.json()).resolves.toEqual({ error: "canal_nao_autenticado" });
  });

  it("identidade não autorizada para a ação: 403", async () => {
    const r = await pedir({ events: [evento()] }, {
      subjectDn: "CN=worker-2,O=NetOps",
      fingerprintSha256: "d".repeat(64),
    });
    expect(r.status).toBe(403);
  });

  it("evento malformado: 422 e NENHUM do lote é gravado", async () => {
    const antes = await contar();
    const r = await pedir(
      { events: [evento(), { event_id: "nao-e-uuid", payload_hash: "curto" }] },
      { subjectDn: DN, fingerprintSha256: IMPRESSAO },
    );
    expect(r.status).toBe(422);
    // O lote é atômico: o evento válido ao lado do inválido também não entra.
    expect(await contar()).toBe(antes);
  });

  it("lote válido: 202 e o evento é gravado", async () => {
    const e = evento();
    const r = await pedir({ events: [e] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    expect(r.status).toBe(202);
    await expect(r.json()).resolves.toEqual({ accepted: 1, duplicates: 0 });

    const [linha] = await h.admin<{ payload_hash: string }[]>`
      select payload_hash from audit_log where event_id = ${e.event_id}`;
    expect(linha!.payload_hash).toBe(e.payload_hash);
  });

  it("reenvio idêntico: 202 com duplicates, JAMAIS 409", async () => {
    const e = evento();
    await pedir({ events: [e] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    const r = await pedir({ events: [e] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    expect(r.status).toBe(202);
    await expect(r.json()).resolves.toEqual({ accepted: 0, duplicates: 1 });
  });

  it("mesmo event_id com params_masked adulterado: 409 e o evento NÃO é regravado", async () => {
    const original = evento();
    await pedir({ events: [original] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });

    const adulterado = evento({ event_id: original.event_id, params_masked: { reason: "outro_motivo" } });
    const r = await pedir({ events: [adulterado] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    expect(r.status).toBe(409);

    const corpo = (await r.json()) as { error: string; conflicts: { event_id: string }[] };
    expect(corpo.error).toBe("conflito_integridade");
    expect(corpo.conflicts[0]!.event_id).toBe(original.event_id);
    // A resposta cita o id e os hashes — nunca o conteúdo divergente.
    expect(JSON.stringify(corpo)).not.toContain("outro_motivo");

    const linhas = await h.admin<{ payload_hash: string }[]>`
      select payload_hash from audit_log where event_id = ${original.event_id}`;
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.payload_hash).toBe(original.payload_hash);
  });

  it("o conflito deixa registro de segurança em escopo de sistema", async () => {
    const linhas = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log where action = 'audit.integrity_conflict'`;
    expect(linhas.length).toBeGreaterThan(0);
    expect(linhas.every((l) => l.org_id === null)).toBe(true);
  });

  it("escopo alegado divergente vira registro de divergência, e o evento vai para sistema", async () => {
    const e = evento({ claimed_org_id: "00000000-0000-0000-0000-0000000000aa" });
    const r = await pedir({ events: [e] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    expect(r.status).toBe(202);

    const [gravado] = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log where event_id = ${e.event_id}`;
    // O escopo veio da VERIFICAÇÃO, não da alegação.
    expect(gravado!.org_id).toBeNull();

    const [divergencia] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where action = 'audit.scope_mismatch'`;
    expect(divergencia!.params_masked.claimed_org_id).toBe("00000000-0000-0000-0000-0000000000aa");
  });

  it("campo fora da lista de permissão não chega à trilha, mesmo vindo do worker", async () => {
    const e = evento({ params_masked: { reason: "ok", token: "nao-deveria-estar-aqui" } });
    await pedir({ events: [e] }, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where event_id = ${e.event_id}`;
    // A redação é reaplicada na ingestão: confiar no remetente para uma garantia
    // que existe porque o remetente pode estar comprometido seria circular.
    expect(linha!.params_masked.token).toBeUndefined();
  });
});
