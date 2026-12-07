import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarConflitos } from "@/lib/audit/integrity-conflict.js";
import { TrilhaIndisponivelError, comFalhaFechada } from "@/lib/audit/availability.js";

/**
 * T186 · Conflito de integridade com a trilha INDISPONÍVEL (FR-021, SR-006).
 *
 * Este é o pior cruzamento possível: alguém adultera um evento exatamente
 * quando a trilha não pode gravar. Perder o registro da adulteração por
 * indisponibilidade é o inverso do que a falha fechada existe para garantir — o
 * atacante ganharia o incidente e o silêncio de brinde.
 */
describe("conflito de integridade sob indisponibilidade da trilha", () => {
  let h: Harness;

  const conflito = [
    { event_id: "01a04da9-0000-7000-8000-000000000950", received_hash: "a".repeat(64), stored_hash: "b".repeat(64) },
  ];

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("com a trilha fora, o registro do conflito FALHA — não é engolido", async () => {
    await h.admin`alter table audit_log rename to audit_log_indisponivel`;
    try {
      await expect(
        h.admin.begin((tx) => registrarConflitos(tx, "worker-1", conflito, "c-1")),
      ).rejects.toThrow();
    } finally {
      await h.admin`alter table audit_log_indisponivel rename to audit_log`;
    }
  });

  it("a ingestão não conclui quando o conflito não pôde ser registrado", async () => {
    await h.admin`alter table audit_log rename to audit_log_indisponivel`;
    try {
      await expect(
        comFalhaFechada(h.admin, () => Promise.resolve("lote-aceito")),
      ).rejects.toBeInstanceOf(TrilhaIndisponivelError);
    } finally {
      await h.admin`alter table audit_log_indisponivel rename to audit_log`;
    }
  });

  it("restaurada a trilha, o mesmo conflito é registrado normalmente", async () => {
    await h.admin.begin((tx) => registrarConflitos(tx, "worker-1", conflito, "c-2"));
    const linhas = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where action = 'audit.integrity_conflict'`;
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.params_masked.event_id).toBe(conflito[0]!.event_id);
  });
});
