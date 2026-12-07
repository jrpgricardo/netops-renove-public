import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarConflitos } from "@/lib/audit/integrity-conflict.js";
import { recordSystemAudit } from "@/lib/audit/writer.js";

/**
 * T145 · A recusa SOBREVIVE (FR-020, SR-005, princípio de auditoria).
 *
 * Identidade recusada, escopo divergente e conflito de integridade são eventos
 * de SEGURANÇA. Se a recusa apenas retornasse erro sem registro, o atacante
 * teria tentativas ilimitadas e invisíveis: quem investiga só veria o silêncio.
 */
describe("ingestão: recusas e conflitos deixam registro em escopo de sistema", () => {
  let h: Harness;

  const lerPorAcao = (acao: string) =>
    h.admin<{ org_id: string | null; environment_id: string | null; params_masked: Record<string, unknown> }[]>`
      select org_id, environment_id, params_masked from audit_log where action = ${acao}`;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("conflito de integridade grava org_id e environment_id nulos", async () => {
    await h.admin.begin((tx) =>
      registrarConflitos(tx, "worker-1", [
        { event_id: "01a04da9-0000-7000-8000-000000000900", received_hash: "a".repeat(64), stored_hash: "b".repeat(64) },
      ], "c-conflito"),
    );

    const linhas = await lerPorAcao("audit.integrity_conflict");
    expect(linhas).toHaveLength(1);
    // Nulo aqui significa SISTEMA. Atribuir o conflito ao par alegado seria
    // acreditar justamente na parte que está sob suspeita.
    expect(linhas[0]!.org_id).toBeNull();
    expect(linhas[0]!.environment_id).toBeNull();
  });

  it("o registro do conflito guarda os DOIS hashes, e nada do conteúdo divergente", async () => {
    const linhas = await lerPorAcao("audit.integrity_conflict");
    const p = linhas[0]!.params_masked;
    expect(p.received_hash).toBe("a".repeat(64));
    expect(p.stored_hash).toBe("b".repeat(64));
    // Ecoar o conteúdo divergente deixaria o atacante escrever na trilha pelo
    // caminho do incidente que ele mesmo provocou.
    expect(Object.keys(p).sort()).toEqual(["event_id", "received_hash", "service_identity", "stored_hash"]);
  });

  it("divergência de escopo é gravada com o par ALEGADO como parâmetro, nunca como escopo", async () => {
    await h.admin.begin((tx) =>
      recordSystemAudit(tx, {
        action: "audit.scope_mismatch",
        outcome: "negado",
        actorId: null,
        correlationId: "c-divergencia",
        params: {
          service_identity: "worker-1",
          claimed_org_id: "org-vitima",
          claimed_environment_id: "env-prod",
          event_id: "01a04da9-0000-7000-8000-000000000901",
        },
      }),
    );

    const [linha] = await lerPorAcao("audit.scope_mismatch");
    expect(linha!.org_id).toBeNull();
    expect(linha!.params_masked.claimed_org_id).toBe("org-vitima");
  });

  it("campo fora da lista de permissão é descartado na recusa", async () => {
    await h.admin.begin((tx) =>
      recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: "c-recusa",
        params: {
          subject_dn: "CN=impostor",
          reason: "impressao_divergente",
          certificado_pem: "-----BEGIN CERTIFICATE-----",
        },
      }),
    );

    const [linha] = await lerPorAcao("worker.identity_rejected");
    expect(linha!.params_masked.reason).toBe("impressao_divergente");
    expect(linha!.params_masked.certificado_pem).toBeUndefined();
  });

  it("o papel da aplicação não consegue apagar a recusa", async () => {
    await expect(
      h.app`delete from audit_log where action = 'worker.identity_rejected'`,
    ).rejects.toThrow(/permission denied|permissão/i);
  });
});
