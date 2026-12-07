import { describe, expect, it } from "vitest";
import {
  avaliarCleanupF2Fortios,
  cleanupF2FortiosCompleto,
  F2_FORTIOS_CLEANUP_TAG_PREFIXES,
} from "@/lib/automacao/f2-fortios-cleanup-precheck.js";

const limpo = {
  sessionActiveCount: 0,
  writeDevicesBound: 0,
  nftTagCount82: 0,
  nftTagCount81: 0,
  deviceInstallationAllowlistLen: 0,
  interrupted: false,
} as const;

describe("f2-fortios-cleanup-precheck (tags residuais / interrupt)", () => {
  it("CLEANUP_OK quando tudo zerado", () => {
    const r = avaliarCleanupF2Fortios(limpo);
    expect(r.ok).toBe(true);
    expect(r.codigo).toBe("CLEANUP_OK");
    expect(r.motivos).toEqual([]);
    expect(cleanupF2FortiosCompleto(limpo)).toBe(true);
    expect(F2_FORTIOS_CLEANUP_TAG_PREFIXES.length).toBeGreaterThan(0);
  });

  it("CLEANUP_INCOMPLETE se tags nft residuais", () => {
    const r = avaliarCleanupF2Fortios({
      ...limpo,
      nftTagCount82: 2,
      nftTagCount81: 1,
    });
    expect(r.ok).toBe(false);
    expect(r.codigo).toBe("CLEANUP_INCOMPLETE");
    expect(r.motivos).toEqual(
      expect.arrayContaining(["nft_tags_82_residual", "nft_tags_81_residual"]),
    );
    expect(cleanupF2FortiosCompleto({ ...limpo, nftTagCount82: 1 })).toBe(
      false,
    );
  });

  it("CLEANUP_INCOMPLETE se sessão ou WRITE residual", () => {
    expect(
      avaliarCleanupF2Fortios({ ...limpo, sessionActiveCount: 1 }).codigo,
    ).toBe("CLEANUP_INCOMPLETE");
    expect(
      avaliarCleanupF2Fortios({ ...limpo, writeDevicesBound: 1 }).motivos,
    ).toContain("write_bind_residual");
    expect(
      avaliarCleanupF2Fortios({
        ...limpo,
        deviceInstallationAllowlistLen: 3,
      }).motivos,
    ).toContain("device_allowlist_residual");
  });

  it("cleanup parcial multi-residual lista todos os motivos", () => {
    const r = avaliarCleanupF2Fortios({
      sessionActiveCount: 1,
      writeDevicesBound: 1,
      nftTagCount82: 1,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 2,
      interrupted: false,
    });
    expect(r.ok).toBe(false);
    expect(r.codigo).toBe("CLEANUP_INCOMPLETE");
    expect(r.motivos).toEqual(
      expect.arrayContaining([
        "sessao_f2_ativa_residual",
        "write_bind_residual",
        "nft_tags_82_residual",
        "device_allowlist_residual",
      ]),
    );
    expect(cleanupF2FortiosCompleto({
      sessionActiveCount: 1,
      writeDevicesBound: 1,
      nftTagCount82: 1,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 2,
      interrupted: false,
    })).toBe(false);
  });

  it("interrupt com residual → CLEANUP_INCOMPLETE_AFTER_INTERRUPT", () => {
    const r = avaliarCleanupF2Fortios({
      ...limpo,
      interrupted: true,
      nftTagCount81: 4,
    });
    expect(r.ok).toBe(false);
    expect(r.codigo).toBe("CLEANUP_INCOMPLETE_AFTER_INTERRUPT");
    expect(r.residual.tags81).toBe(4);
  });

  it("interrupt com zeragem ainda CLEANUP_OK", () => {
    expect(
      avaliarCleanupF2Fortios({ ...limpo, interrupted: true }),
    ).toMatchObject({ ok: true, codigo: "CLEANUP_OK" });
  });

  it("contagem negativa/NaN tratada como residual (fail-closed)", () => {
    const r = avaliarCleanupF2Fortios({
      ...limpo,
      nftTagCount82: -1,
    });
    expect(r.ok).toBe(false);
    expect(r.codigo).toBe("CLEANUP_INCOMPLETE");
  });
});
