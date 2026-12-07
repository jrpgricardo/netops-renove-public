import { describe, expect, it } from "vitest";
import {
  assertSessaoF2FortiosNaoExpirada,
  avaliarAlinhamentoHashPlaybookF2Fortios,
  avaliarVaultRoDisponivelF2Fortios,
  classificarSessaoF2Fortios,
} from "@/lib/automacao/f2-fortios-session-guards.js";
import { DomainError } from "@/lib/api/session.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

describe("f2-fortios-session-guards (fail-closed, sem vault read)", () => {
  it("classifica sessão ativa / expirada / revogada / ausente", () => {
    const agora = new Date("2026-09-25T13:00:00Z");
    expect(classificarSessaoF2Fortios(null, agora)).toBe("ausente");
    expect(
      classificarSessaoF2Fortios(
        {
          status: "revogada",
          starts_at: new Date("2026-09-25T12:00:00Z"),
          ends_at: new Date("2026-09-25T14:00:00Z"),
        },
        agora,
      ),
    ).toBe("revogada");
    expect(
      classificarSessaoF2Fortios(
        {
          status: "ativa",
          starts_at: new Date("2026-09-25T12:00:00Z"),
          ends_at: new Date("2026-09-25T14:00:00Z"),
        },
        agora,
      ),
    ).toBe("ativa");
    expect(
      classificarSessaoF2Fortios(
        {
          status: "ativa",
          starts_at: new Date("2026-09-25T12:00:00Z"),
          ends_at: new Date("2026-09-25T12:30:00Z"),
        },
        agora,
      ),
    ).toBe("expirada");
    expect(
      classificarSessaoF2Fortios(
        {
          status: "ativa",
          starts_at: new Date("2026-09-25T14:00:00Z"),
          ends_at: new Date("2026-09-25T16:00:00Z"),
        },
        agora,
      ),
    ).toBe("ainda_nao_iniciada");
    expect(
      classificarSessaoF2Fortios(
        {
          status: "ativa",
          starts_at: new Date(Number.NaN),
          ends_at: new Date(Number.NaN),
        },
        agora,
      ),
    ).toBe("expirada");
  });

  it("assertSessaoF2FortiosNaoExpirada → f2_fortios_sessao_expirada", () => {
    const agora = new Date("2026-09-25T15:00:00Z");
    expect(() =>
      assertSessaoF2FortiosNaoExpirada(
        {
          status: "ativa",
          starts_at: new Date("2026-09-25T12:00:00Z"),
          ends_at: new Date("2026-09-25T14:00:00Z"),
        },
        agora,
      ),
    ).toThrow(DomainError);
    try {
      assertSessaoF2FortiosNaoExpirada(
        {
          status: "ativa",
          starts_at: new Date("2026-09-25T12:00:00Z"),
          ends_at: new Date("2026-09-25T14:00:00Z"),
        },
        agora,
      );
    } catch (e) {
      expect(e).toMatchObject({
        status: 409,
        code: "f2_fortios_sessao_expirada",
      });
    }
  });

  it("assert ausente → f2_fortios_sessao_obrigatoria", () => {
    try {
      assertSessaoF2FortiosNaoExpirada(null);
      expect.unreachable("deveria lançar DomainError");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e).toMatchObject({
        status: 409,
        code: "f2_fortios_sessao_obrigatoria",
      });
    }
  });

  it("assert ainda_nao_iniciada / revogada → f2_fortios_sessao_obrigatoria (≠ expirada)", () => {
    const agora = new Date("2026-09-25T13:00:00Z");
    for (const sessao of [
      {
        status: "ativa" as const,
        starts_at: new Date("2026-09-25T14:00:00Z"),
        ends_at: new Date("2026-09-25T16:00:00Z"),
      },
      {
        status: "revogada" as const,
        starts_at: new Date("2026-09-25T12:00:00Z"),
        ends_at: new Date("2026-09-25T14:00:00Z"),
      },
    ]) {
      try {
        assertSessaoF2FortiosNaoExpirada(sessao, agora);
        expect.unreachable("deveria lançar DomainError");
      } catch (e) {
        expect(e).toMatchObject({
          status: 409,
          code: "f2_fortios_sessao_obrigatoria",
        });
      }
    }
  });

  it("hash diverge fail-closed sem ler vault", () => {
    expect(
      avaliarAlinhamentoHashPlaybookF2Fortios({
        diskHash: HASH_A,
        catalogHash: HASH_A,
        contentHashesDoc: HASH_A,
        awxProjectHash: HASH_A,
      }),
    ).toEqual({ ok: true });
    expect(
      avaliarAlinhamentoHashPlaybookF2Fortios({
        diskHash: HASH_A,
        catalogHash: HASH_B,
      }),
    ).toEqual({
      ok: false,
      codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      motivos: ["disk_vs_catalog"],
    });
    expect(
      avaliarAlinhamentoHashPlaybookF2Fortios({
        diskHash: HASH_A,
        catalogHash: HASH_A,
        awxProjectHash: HASH_B,
      }).ok,
    ).toBe(false);
  });

  it("hash formato inválido / disk_vs_content_hashes_md → diverge", () => {
    expect(
      avaliarAlinhamentoHashPlaybookF2Fortios({
        diskHash: "not-a-hash",
        catalogHash: HASH_A,
      }),
    ).toEqual({
      ok: false,
      codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      motivos: ["hash_formato_invalido"],
    });
    expect(
      avaliarAlinhamentoHashPlaybookF2Fortios({
        diskHash: HASH_A,
        catalogHash: HASH_A,
        contentHashesDoc: HASH_B,
      }),
    ).toEqual({
      ok: false,
      codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      motivos: ["disk_vs_content_hashes_md"],
    });
  });

  it("vault unavailable fail-closed (flag only — sem kv get)", () => {
    expect(
      avaliarVaultRoDisponivelF2Fortios({
        vaultHttpReachable: true,
        vaultVersionReadable: true,
      }),
    ).toEqual({ ok: true });
    expect(
      avaliarVaultRoDisponivelF2Fortios({
        vaultHttpReachable: true,
        vaultVersionReadable: false,
      }),
    ).toEqual({ ok: false, codigo: "PRECHECK_RO_VAULT_UNAVAILABLE" });
    expect(
      avaliarVaultRoDisponivelF2Fortios({
        vaultHttpReachable: false,
        vaultVersionReadable: false,
      }),
    ).toEqual({ ok: false, codigo: "PRECHECK_RO_VAULT_UNAVAILABLE" });
    // HTTP caído com flag “versão legível” otimista ainda fail-closed.
    expect(
      avaliarVaultRoDisponivelF2Fortios({
        vaultHttpReachable: false,
        vaultVersionReadable: true,
      }),
    ).toEqual({ ok: false, codigo: "PRECHECK_RO_VAULT_UNAVAILABLE" });
  });
});
