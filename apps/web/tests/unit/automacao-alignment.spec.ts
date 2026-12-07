import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import { checkPlaybookAlignment } from "../../lib/automacao/alignment.js";
import { AwxClientError } from "../../lib/automacao/awx-types.js";
import { DomainError } from "../../lib/api/session.js";

/** T1032 · Gate de drift catálogo × AWX com tx + assertTemplateExists mock. */
const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-1", environmentId: "env-1" };

const playbookOk = {
  id: "pb-1",
  awx_job_template_id: "42",
  content_hash: "a".repeat(64),
  homologation_status: "homologado",
  lab_only: true,
  active: true,
};

function txAlign(opts: {
  playbook?: typeof playbookOk | null;
  instanceId?: string;
  inventoryPresente?: boolean;
}): postgres.TransactionSql {
  return ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("from automation_playbook")) {
      return Promise.resolve(opts.playbook === null ? [] : [opts.playbook ?? playbookOk]);
    }
    if (q.includes("from automation_awx_instance") && q.includes("select id")) {
      return Promise.resolve([{ id: opts.instanceId ?? "inst-1" }]);
    }
    if (q.includes("automation_inventory_binding") && q.includes("exists")) {
      return Promise.resolve([{ presente: opts.inventoryPresente ?? true }]);
    }
    if (q.includes("insert into automation_playbook_alignment")) {
      return Promise.resolve([]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
}

describe("checkPlaybookAlignment", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("alinhado quando template+hash+inventário lab + catálogo homologado", async () => {
    const tx = txAlign({});
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", "u1", "corr-1", {
      assertTemplateExists: () => Promise.resolve(),
    });
    expect(r).toMatchObject({
      playbook_id: "pb-1",
      result: "alinhado",
      template_found: true,
      hash_matches: true,
      inventory_lab_only: true,
    });
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.catalog.aligned",
        outcome: "sucesso",
      }),
    );
  });

  it("awx_drift quando job template inexistente", async () => {
    const tx = txAlign({});
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", "u1", "corr-2", {
      assertTemplateExists: () => Promise.reject(new AwxClientError("job_template_inexistente")),
    });
    expect(r.result).toBe("awx_drift");
    expect(r.template_found).toBe(false);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.catalog.drift", outcome: "negado" }),
    );
  });

  it("motor_indisponivel quando falha de rede no assert", async () => {
    const tx = txAlign({});
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", null, "corr-3", {
      assertTemplateExists: () => Promise.reject(new AwxClientError("awx_indisponivel")),
    });
    expect(r.result).toBe("motor_indisponivel");
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.catalog.motor_unavailable",
        outcome: "falha",
        params: expect.objectContaining({
          result: "motor_indisponivel",
          correlation_id: "corr-3",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("awx_drift sem binding de inventário lab ativo", async () => {
    const tx = txAlign({ inventoryPresente: false });
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", "u1", "corr-4", {
      assertTemplateExists: () => Promise.resolve(),
    });
    expect(r).toMatchObject({
      result: "awx_drift",
      template_found: true,
      inventory_lab_only: false,
    });
  });

  it("alinhado com lab_only=false mesmo sem inventário lab", async () => {
    const tx = txAlign({
      playbook: { ...playbookOk, lab_only: false },
      inventoryPresente: false,
    });
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", "u1", "corr-prod", {
      assertTemplateExists: () => Promise.resolve(),
    });
    expect(r).toMatchObject({
      result: "alinhado",
      template_found: true,
      inventory_lab_only: false,
    });
  });

  it("corrida no get-or-create reutiliza a instância já criada", async () => {
    let selects = 0;
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("from automation_playbook")) return Promise.resolve([playbookOk]);
      if (q.includes("insert into automation_awx_instance")) return Promise.resolve([]);
      if (q.includes("from automation_awx_instance") && q.includes("select id")) {
        selects += 1;
        return Promise.resolve(selects === 1 ? [] : [{ id: "inst-corrida" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ presente: true }]);
      }
      if (q.includes("insert into automation_playbook_alignment")) return Promise.resolve([]);
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const r = await checkPlaybookAlignment(tx, scope, "pb-1", "u1", "corr-23505", {
      assertTemplateExists: () => Promise.resolve(),
    });
    expect(r.result).toBe("alinhado");
    expect(selects).toBe(2);
    expect(audit.mock.calls[0]?.[2].params).toMatchObject({ instance_id: "inst-corrida" });
  });

  it("404 playbook_nao_catalogado", async () => {
    const tx = txAlign({ playbook: null });
    await expect(
      checkPlaybookAlignment(tx, scope, "missing", "u1", "corr-5", {
        assertTemplateExists: () => Promise.resolve(),
      }),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      checkPlaybookAlignment(tx, scope, "missing", "u1", "corr-5", {
        assertTemplateExists: () => Promise.resolve(),
      }),
    ).rejects.toMatchObject({ status: 404, code: "playbook_nao_catalogado" });
  });
});
