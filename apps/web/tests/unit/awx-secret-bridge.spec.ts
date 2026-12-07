import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

vi.mock("../../lib/rbac/engine.js", () => ({
  decide: vi.fn(() => ({ allowed: true })),
}));

import { recordAudit } from "../../lib/audit/writer.js";
import { decide } from "../../lib/rbac/engine.js";
import { resolverSegredoParaLaunch } from "../../lib/automacao/awx-secret-bridge.js";
import { ALLOWED_FIELDS } from "../../lib/audit/redact.js";

const audit = vi.mocked(recordAudit);
const decidir = vi.mocked(decide);

const scope = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "gestor-1",
  principal: { role: "gestor" as const, unitRestriction: [] as const },
};

const SEGREDO = "valor-efemero-awx-launch-nunca-trilha";

/** T931/T936 · Secret-bridge de launch — valor só em memória; zero na trilha. */
describe("awx-secret-bridge (W6)", () => {
  beforeEach(() => {
    audit.mockReset();
    decidir.mockReset();
    decidir.mockReturnValue({ allowed: true });
  });

  function txComCredencial(linha: Record<string, unknown> | null): postgres.TransactionSql {
    const fn = (() => Promise.resolve(linha ? [linha] : [])) as unknown as postgres.TransactionSql;
    return fn;
  }

  it("resolve valor em memória e audita sem ecoar o segredo", async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ data: { data: { password: SEGREDO } } }), { status: 200 }),
      );

    try {
      const r = await resolverSegredoParaLaunch(
        txComCredencial({
          id: "cred-1",
          status: "ativa",
          environment_id: "env-1",
          vault_path: "org/env/cred",
          vault_version: 1,
          auth_method: "ssh_password",
        }),
        scope,
        ator,
        "corr-1",
        "cred-1",
        { BAO_ADDR: "http://bao.test", BAO_TOKEN: "t", BAO_MOUNT: "secret" },
      );
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.segredo.fields.password ?? r.segredo.fields.token).toBe(SEGREDO);

      const evento = audit.mock.calls.map((c) => c[2]).find((e) => e.action === "automation.secret_access");
      expect(evento).toBeDefined();
      const serial = JSON.stringify(evento);
      expect(serial).not.toContain(SEGREDO);
      expect(evento!.params).toMatchObject({
        credential_id: "cred-1",
        purpose: "awx_launch",
      });
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("RBAC negado → automation.execution.denied sem ler cofre", async () => {
    decidir.mockReturnValue({ allowed: false, reason: "perfil_sem_permissao" });
    const fetchSpy = vi.fn();
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as typeof fetch;
    try {
      const r = await resolverSegredoParaLaunch(
        txComCredencial(null),
        scope,
        ator,
        "corr-2",
        "cred-1",
      );
      expect(r).toEqual({ ok: false, motivo: "sem_permissao" });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("credencial inexistente / revogada / outro ambiente", async () => {
    expect(
      await resolverSegredoParaLaunch(txComCredencial(null), scope, ator, "c", "cred-x"),
    ).toEqual({ ok: false, motivo: "credencial_inexistente" });

    expect(
      await resolverSegredoParaLaunch(
        txComCredencial({
          id: "cred-1", status: "revogada", environment_id: "env-1",
          vault_path: "p", vault_version: 1, auth_method: "ssh_password",
        }),
        scope, ator, "c", "cred-1",
      ),
    ).toEqual({ ok: false, motivo: "credencial_revogada" });

    expect(
      await resolverSegredoParaLaunch(
        txComCredencial({
          id: "cred-1", status: "ativa", environment_id: "env-outro",
          vault_path: "p", vault_version: 1, auth_method: "ssh_password",
        }),
        scope, ator, "c", "cred-1",
      ),
    ).toEqual({ ok: false, motivo: "credencial_de_outro_ambiente" });
  });

  it("cofre indisponível → motivo tipado sem ecoar valor", async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("down"));
    try {
      const r = await resolverSegredoParaLaunch(
        txComCredencial({
          id: "cred-1", status: "ativa", environment_id: "env-1",
          vault_path: "p", vault_version: 1, auth_method: "api_token",
        }),
        scope, ator, "c", "cred-1",
        { BAO_ADDR: "http://bao.test", BAO_TOKEN: "t" },
      );
      expect(r).toEqual({ ok: false, motivo: "cofre_indisponivel" });
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("ALLOWED_FIELDS de secret_access não admite campos de segredo", () => {
    expect(ALLOWED_FIELDS["automation.secret_access"]).toEqual([
      "credential_id", "purpose", "correlation_id",
    ]);
  });

  it("chamador único: só awx-launch importa a ponte", () => {
    const root = join(import.meta.dirname, "../..");
    const permitidos = new Set([
      join(root, "lib/automacao/awx-secret-bridge.ts"),
      join(root, "tests/unit/awx-secret-bridge.spec.ts"),
      join(root, "lib/automacao/awx-launch.ts"),
      join(root, "tests/unit/awx-launch.spec.ts"),
    ]);
    const ofensores: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        if (nome === "node_modules" || nome === ".next" || nome === "coverage") continue;
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) {
          varrer(caminho);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(nome)) continue;
        if (permitidos.has(caminho)) continue;
        const fonte = readFileSync(caminho, "utf8");
        if (/from\s+["'][^"']*automacao\/awx-secret-bridge(\.js)?["']/.test(fonte)) {
          ofensores.push(caminho.slice(root.length + 1));
        }
      }
    };
    varrer(join(root, "lib"));
    varrer(join(root, "app"));
    varrer(join(root, "tests"));
    expect(ofensores, ofensores.join("\n")).toEqual([]);
  });
});
