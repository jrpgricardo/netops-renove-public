import { describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import { homologarPlaybook } from "../../lib/automacao/publish-playbook.js";

/**
 * T1077 · Testes unitários da homologação de playbook (content_hash gate).
 *
 * Sem Compose/Testcontainers — tx mockada.
 */

const audit = vi.mocked(recordAudit);
const escopo = { orgId: "org-1", environmentId: "env-1" };
const VALID_HASH = "a".repeat(64); // SHA-256 hexadecimal mínimo válido
const ACTOR = "usr-teste";
const CORRELATION = "corr-test-001";

function makeTx(rows: unknown): postgres.TransactionSql {
  const fn = vi.fn().mockResolvedValue(rows);
  return fn as unknown as postgres.TransactionSql;
}

function makeUpdateTx(selectRows: unknown): postgres.TransactionSql {
  let call = 0;
  const fn = vi.fn().mockImplementation(() => {
    call++;
    // 1ª chamada: SELECT (rows), 2ª: UPDATE (vazio), 3ª: audit (vazio)
    if (call === 1) return Promise.resolve(selectRows);
    return Promise.resolve([]);
  });
  return fn as unknown as postgres.TransactionSql;
}

describe("homologarPlaybook — gate content_hash", () => {
  it("rejeita content_hash vazio com 422", async () => {
    const tx = makeTx([]);
    await expect(
      homologarPlaybook(tx, escopo, "uuid-qualquer", "", ACTOR, CORRELATION),
    ).rejects.toMatchObject({ status: 422, code: "content_hash_obrigatorio" });
  });

  it("rejeita content_hash só de espaços com 422", async () => {
    const tx = makeTx([]);
    await expect(
      homologarPlaybook(tx, escopo, "uuid-qualquer", "   ", ACTOR, CORRELATION),
    ).rejects.toMatchObject({ status: 422, code: "content_hash_obrigatorio" });
  });

  it("404 quando playbook não encontrado no par org+ambiente", async () => {
    // SELECT retorna []
    const tx = makeTx([]);
    await expect(
      homologarPlaybook(tx, escopo, "uuid-nao-existe", VALID_HASH, ACTOR, CORRELATION),
    ).rejects.toMatchObject({ status: 404, code: "playbook_nao_catalogado" });
  });

  it("aceita homologar playbook lab_only=false (aceitação PRD)", async () => {
    const tx = makeTx([
      {
        id: "pb-1",
        homologation_status: "pendente",
        lab_only: false,
        content_hash: null,
        active: true,
        slug: "prod-vlan",
        version: 1,
        risk: "medio",
        rollback_declared: true,
        command_class: "vlan",
      },
    ]);
    const out = await homologarPlaybook(
      tx,
      escopo,
      "pb-1",
      VALID_HASH,
      ACTOR,
      CORRELATION,
    );
    expect(out).toMatchObject({
      playbook_id: "pb-1",
      homologation_status: "homologado",
      content_hash: VALID_HASH,
    });
  });

  it("idempotente: já homologado com mesmo hash — não lança, devolve sucesso e audita", async () => {
    const tx = makeTx([
      {
        id: "pb-2",
        homologation_status: "homologado",
        lab_only: true,
        content_hash: VALID_HASH,
        active: true,
        slug: "lab-routeros-vlan",
        version: 1,
        risk: "baixo",
        rollback_declared: true,
        command_class: "vlan",
      },
    ]);
    audit.mockReset();
    const result = await homologarPlaybook(tx, escopo, "pb-2", VALID_HASH, ACTOR, CORRELATION);
    expect(result.homologation_status).toBe("homologado");
    expect(result.content_hash).toBe(VALID_HASH);
    expect(audit).toHaveBeenCalledOnce();
    const eventoIdempotente = audit.mock.calls[0]![2] as {
      action: string;
      outcome: string;
      params: Record<string, unknown>;
    };
    expect(eventoIdempotente.action).toBe("automation.catalog.published");
    expect(eventoIdempotente.outcome).toBe("sucesso");
    expect(eventoIdempotente.params).toMatchObject({
      playbook_id: "pb-2",
      content_hash: VALID_HASH,
      idempotente: true,
      slug: "lab-routeros-vlan",
    });
  });

  it("homologação nova: atualiza status + hash, grava auditoria", async () => {
    const tx = makeUpdateTx([
      {
        id: "pb-3",
        homologation_status: "pendente",
        lab_only: true,
        content_hash: null,
        active: true,
        slug: "lab-routeros-vlan",
        version: 2,
        risk: "baixo",
        rollback_declared: true,
        command_class: "vlan",
      },
    ]);
    audit.mockReset();
    const result = await homologarPlaybook(tx, escopo, "pb-3", VALID_HASH, ACTOR, CORRELATION);
    expect(result.homologation_status).toBe("homologado");
    expect(result.content_hash).toBe(VALID_HASH);
    expect(result.playbook_id).toBe("pb-3");
    expect(audit).toHaveBeenCalledOnce();
    const eventoNovo = audit.mock.calls[0]![2] as {
      action: string;
      outcome: string;
      targetId: string;
      params: Record<string, unknown>;
    };
    expect(eventoNovo.action).toBe("automation.catalog.published");
    expect(eventoNovo.outcome).toBe("sucesso");
    expect(eventoNovo.targetId).toBe("pb-3");
    expect(eventoNovo.params).toMatchObject({
      playbook_id: "pb-3",
      content_hash: VALID_HASH,
      command_class: "vlan",
    });
  });

  it("hash diferente do registrado: aceita e homologa com novo hash", async () => {
    const NOVO_HASH = "b".repeat(64);
    const tx = makeUpdateTx([
      {
        id: "pb-4",
        homologation_status: "homologado",
        lab_only: true,
        content_hash: VALID_HASH, // hash antigo
        active: true,
        slug: "lab-x",
        version: 1,
        risk: "medio",
        rollback_declared: false,
        command_class: "vlan",
      },
    ]);
    audit.mockReset();
    const result = await homologarPlaybook(tx, escopo, "pb-4", NOVO_HASH, ACTOR, CORRELATION);
    expect(result.content_hash).toBe(NOVO_HASH);
    expect(result.homologation_status).toBe("homologado");
  });

  it("falha fechada: se a auditoria rejeita, a exceção sobe (TX do caller reverte)", async () => {
    const tx = makeUpdateTx([
      {
        id: "pb-5",
        homologation_status: "rascunho",
        lab_only: true,
        content_hash: null,
        active: true,
        slug: "lab-routeros-vlan",
        version: 3,
        risk: "baixo",
        rollback_declared: true,
        command_class: "vlan",
      },
    ]);
    audit.mockReset();
    audit.mockRejectedValueOnce(new Error("audit_log check_violation"));
    await expect(
      homologarPlaybook(tx, escopo, "pb-5", VALID_HASH, ACTOR, CORRELATION),
    ).rejects.toThrow(/audit_log check_violation/);
  });
});
