import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("@/lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

vi.mock("@/lib/rbac/engine.js", () => ({
  decide: vi.fn(() => ({ allowed: true })),
}));

import { recordAudit } from "@/lib/audit/writer.js";
import { decide } from "@/lib/rbac/engine.js";
import {
  resolverSegredoParaLeituraOxidized,
  resolverSegredoParaSync,
  resolverSegredoParaVerificacao,
} from "@/lib/connectors/secret-bridge.js";

const audit = vi.mocked(recordAudit);
const decidir = vi.mocked(decide);

const escopo = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "eng-1",
  principal: { role: "engenheiro" as const, unitRestriction: [] as const },
};

const SEGREDO = "token-efemero-unit-test-nunca-ecoar";

function txComLinha(linha: Record<string, unknown> | null): postgres.TransactionSql {
  const fn = (() => Promise.resolve(linha ? [linha] : [])) as unknown as postgres.TransactionSql;
  return fn;
}

const linhaBoa = {
  id: "conn-1",
  kind: "nautobot",
  base_url: "https://nautobot.cliente.test",
  status: "ativo",
  timeout_ms: 5000,
  credential_id: "cred-1",
  cred_status: "ativa",
  cred_env: "env-1",
  vault_path: "org/env/cred",
  vault_version: 2,
  auth_method: "api_token",
};

function mockCofreOk(valor = SEGREDO, campo = "token") {
  const prev = globalThis.fetch;
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({ data: { data: { [campo]: valor } } }), { status: 200 }),
    );
  return () => {
    globalThis.fetch = prev;
  };
}

describe("connector secret-bridge (unit)", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    audit.mockReset();
    decidir.mockReset();
    decidir.mockReturnValue({ allowed: true });
    process.env.CONNECTOR_ALLOWLIST = ".cliente.test";
    delete process.env.BAO_ADDR;
    delete process.env.BAO_TOKEN;
    delete process.env.BAO_MOUNT;
  });

  afterEach(() => {
    process.env = { ...envBackup };
  });

  describe("resolverSegredoParaVerificacao", () => {
    it("RBAC negado devolve sem_permissao", async () => {
      decidir.mockReturnValue({ allowed: false, reason: "perfil_sem_permissao" });
      const r = await resolverSegredoParaVerificacao(
        txComLinha(linhaBoa),
        escopo,
        ator,
        "corr-rbac",
        "conn-1",
      );
      expect(r).toEqual({ ok: false, motivo: "sem_permissao" });
      expect(audit).toHaveBeenCalled();
      const eventoNegado = audit.mock.calls.at(-1)?.[2] as { outcome?: string; params?: { purpose?: string } };
      expect(eventoNegado.outcome).toBe("negado");
      expect(eventoNegado.params?.purpose).toBe("negado:sem_permissao");
    });

    it("conector inexistente", async () => {
      expect(
        await resolverSegredoParaVerificacao(txComLinha(null), escopo, ator, "c", "conn-x"),
      ).toEqual({ ok: false, motivo: "conector_inexistente" });
    });

    it("conector arquivado", async () => {
      expect(
        await resolverSegredoParaVerificacao(
          txComLinha({ ...linhaBoa, status: "arquivado" }),
          escopo,
          ator,
          "c",
          "conn-1",
        ),
      ).toEqual({ ok: false, motivo: "conector_arquivado" });
    });

    it("credencial ausente no join", async () => {
      expect(
        await resolverSegredoParaVerificacao(
          txComLinha({ ...linhaBoa, cred_status: null, vault_path: null, vault_version: null }),
          escopo,
          ator,
          "c",
          "conn-1",
        ),
      ).toEqual({ ok: false, motivo: "credencial_inexistente" });
    });

    it("credencial revogada", async () => {
      expect(
        await resolverSegredoParaVerificacao(
          txComLinha({ ...linhaBoa, cred_status: "revogada" }),
          escopo,
          ator,
          "c",
          "conn-1",
        ),
      ).toEqual({ ok: false, motivo: "credencial_revogada" });
    });

    it("credencial de outro ambiente", async () => {
      expect(
        await resolverSegredoParaVerificacao(
          txComLinha({ ...linhaBoa, cred_env: "env-outro" }),
          escopo,
          ator,
          "c",
          "conn-1",
        ),
      ).toEqual({ ok: false, motivo: "credencial_de_outro_ambiente" });
    });

    it("destino fora da allowlist", async () => {
      expect(
        await resolverSegredoParaVerificacao(
          txComLinha({ ...linhaBoa, base_url: "https://nautobot.atacante.net" }),
          escopo,
          ator,
          "c",
          "conn-1",
        ),
      ).toEqual({ ok: false, motivo: "destino_nao_autorizado" });
    });

    it("auth_method desconhecido bloqueia antes do cofre", async () => {
      const fetchSpy = vi.fn();
      const rest = mockCofreOk();
      const prev = globalThis.fetch;
      globalThis.fetch = fetchSpy as typeof fetch;
      try {
        expect(
          await resolverSegredoParaVerificacao(
            txComLinha({ ...linhaBoa, auth_method: "metodo_inexistente" }),
            escopo,
            ator,
            "c",
            "conn-1",
          ),
        ).toEqual({ ok: false, motivo: "credencial_inexistente" });
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        globalThis.fetch = prev;
        rest();
      }
    });

    it("cofre sem BAO_ADDR", async () => {
      const r = await resolverSegredoParaVerificacao(
        txComLinha(linhaBoa),
        escopo,
        ator,
        "c",
        "conn-1",
      );
      expect(r).toEqual({ ok: false, motivo: "cofre_indisponivel" });
    });

    it("cofre 404 → segredo_inexistente", async () => {
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const prev = globalThis.fetch;
      globalThis.fetch = () => Promise.resolve(new Response("", { status: 404 }));
      try {
        const r = await resolverSegredoParaVerificacao(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "c",
          "conn-1",
        );
        expect(r).toEqual({ ok: false, motivo: "segredo_inexistente" });
      } finally {
        globalThis.fetch = prev;
      }
    });

    it("cofre erro HTTP → cofre_indisponivel", async () => {
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const prev = globalThis.fetch;
      globalThis.fetch = () => Promise.resolve(new Response("", { status: 500 }));
      try {
        const r = await resolverSegredoParaVerificacao(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "c",
          "conn-1",
        );
        expect(r).toEqual({ ok: false, motivo: "cofre_indisponivel" });
      } finally {
        globalThis.fetch = prev;
      }
    });

    it("campo vazio no cofre → segredo_inexistente", async () => {
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      process.env.BAO_MOUNT = "kv";
      const rest = mockCofreOk("", "token");
      try {
        const r = await resolverSegredoParaVerificacao(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "c",
          "conn-1",
        );
        expect(r).toEqual({ ok: false, motivo: "segredo_inexistente" });
      } finally {
        rest();
      }
    });

    it("fetch rejeitado → cofre_indisponivel", async () => {
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const prev = globalThis.fetch;
      globalThis.fetch = () => Promise.reject(new Error("rede"));
      try {
        const r = await resolverSegredoParaVerificacao(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "c",
          "conn-1",
        );
        expect(r).toEqual({ ok: false, motivo: "cofre_indisponivel" });
      } finally {
        globalThis.fetch = prev;
      }
    });

    it("sucesso resolve alvo e audita purpose connector_check", async () => {
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const rest = mockCofreOk();
      try {
        const r = await resolverSegredoParaVerificacao(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "corr-ok",
          "conn-1",
        );
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.alvo.segredo.valor).toBe(SEGREDO);
        expect(r.alvo.segredo.authMethod).toBe("api_token");
        expect(audit).toHaveBeenCalledWith(
          expect.anything(),
          escopo,
          expect.objectContaining({
            action: "connector.secret_access",
            outcome: "sucesso",
            params: { connector_id: "conn-1", credential_id: "cred-1", purpose: "connector_check" },
          }),
        );
        const serial = JSON.stringify(audit.mock.calls);
        expect(serial).not.toContain(SEGREDO);
      } finally {
        rest();
      }
    });
  });

  describe("resolverSegredoParaSync", () => {
    it("RBAC connector.sync negado", async () => {
      decidir.mockImplementation((_p, action) =>
        action === "connector.sync"
          ? { allowed: false as const, reason: "perfil_sem_permissao" as const }
          : { allowed: true as const },
      );
      const r = await resolverSegredoParaSync(txComLinha(linhaBoa), escopo, ator, "c", "conn-1");
      expect(r).toEqual({ ok: false, motivo: "sem_permissao" });
    });

    it("sucesso audita purpose connector_sync", async () => {
      decidir.mockImplementation((_p, action) =>
        action === "connector.sync" || action === "connector.check"
          ? { allowed: true as const }
          : { allowed: false as const, reason: "perfil_sem_permissao" as const },
      );
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const rest = mockCofreOk();
      try {
        const r = await resolverSegredoParaSync(
          txComLinha(linhaBoa),
          escopo,
          ator,
          "c-sync",
          "conn-1",
        );
        expect(r.ok).toBe(true);
        expect(audit).toHaveBeenCalled();
        const eventoSync = audit.mock.calls.at(-1)?.[2] as { params?: { purpose?: string } };
        expect(eventoSync.params?.purpose).toBe("connector_sync");
      } finally {
        rest();
      }
    });
  });

  describe("resolverSegredoParaLeituraOxidized", () => {
    it("recusa conector que não é oxidized", async () => {
      decidir.mockImplementation((_p, action) =>
        action === "device.raw_output.read"
          ? { allowed: true as const }
          : { allowed: false as const, reason: "perfil_sem_permissao" as const },
      );
      const r = await resolverSegredoParaLeituraOxidized(
        txComLinha(linhaBoa),
        escopo,
        ator,
        "c",
        "conn-1",
      );
      expect(r).toEqual({ ok: false, motivo: "conector_tipo_errado" });
    });

    it("sucesso com kind oxidized audita oxidized_read", async () => {
      decidir.mockImplementation((_p, action) =>
        action === "device.raw_output.read"
          ? { allowed: true as const }
          : { allowed: false as const, reason: "perfil_sem_permissao" as const },
      );
      process.env.BAO_ADDR = "http://bao.test";
      process.env.BAO_TOKEN = "t";
      const rest = mockCofreOk(SEGREDO, "password");
      try {
        const r = await resolverSegredoParaLeituraOxidized(
          txComLinha({
            ...linhaBoa,
            kind: "oxidized",
            base_url: "https://oxidized.cliente.test",
            auth_method: "ssh_password",
          }),
          escopo,
          ator,
          "c-ox",
          "conn-1",
        );
        expect(r.ok).toBe(true);
        expect(audit).toHaveBeenCalled();
        const eventoOx = audit.mock.calls.at(-1)?.[2] as { params?: { purpose?: string } };
        expect(eventoOx.params?.purpose).toBe("oxidized_read");
      } finally {
        rest();
      }
    });
  });
});