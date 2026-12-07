import { describe, expect, it } from "vitest";
import {
  avaliarWriteCleanupSnapshot,
  F2_CML_IOSXE_CLEANUP_TAG_PREFIXES,
  F2_FORTIOS_CLEANUP_TAG_PREFIXES,
  SC134_CLEANUP_TAG_PREFIXES,
  writeCleanupCompleto,
} from "@/lib/automacao/write-cleanup-snapshot.js";
import {
  avaliarCleanupF2Fortios,
  cleanupF2FortiosCompleto,
} from "@/lib/automacao/f2-fortios-cleanup-precheck.js";

const limpo = {
  sessionActiveCount: 0,
  writeDevicesBound: 0,
  nftTagCount82: 0,
  nftTagCount81: 0,
  deviceInstallationAllowlistLen: 0,
  interrupted: false,
} as const;

describe("write-cleanup-snapshot (B-045c cross-vendor)", () => {
  it("inventário de tags WRITE distintos por trilho", () => {
    expect(SC134_CLEANUP_TAG_PREFIXES).toEqual(
      expect.arrayContaining([
        "netops-sc134-w",
        "netops-sc134-cbx",
        "netops-sc134-awx",
      ]),
    );
    expect(F2_CML_IOSXE_CLEANUP_TAG_PREFIXES).toEqual(["netops-cml-iosxe-w"]);
    expect(F2_FORTIOS_CLEANUP_TAG_PREFIXES.length).toBeGreaterThan(0);
    // Sem colisão de prefixo entre trilhos WRITE.
    const all = [
      ...SC134_CLEANUP_TAG_PREFIXES,
      ...F2_CML_IOSXE_CLEANUP_TAG_PREFIXES,
      ...F2_FORTIOS_CLEANUP_TAG_PREFIXES,
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it("CLEANUP_OK quando tudo zerado", () => {
    const r = avaliarWriteCleanupSnapshot(limpo);
    expect(r.ok).toBe(true);
    expect(r.codigo).toBe("CLEANUP_OK");
    expect(writeCleanupCompleto(limpo)).toBe(true);
  });

  it("CLEANUP_INCOMPLETE se residual; interrupt altera código", () => {
    expect(
      avaliarWriteCleanupSnapshot({ ...limpo, nftTagCount82: 1 }).codigo,
    ).toBe("CLEANUP_INCOMPLETE");
    expect(
      avaliarWriteCleanupSnapshot({
        ...limpo,
        interrupted: true,
        writeDevicesBound: 1,
      }).codigo,
    ).toBe("CLEANUP_INCOMPLETE_AFTER_INTERRUPT");
  });

  it("alias Forti delega ao avaliador compartilhado", () => {
    const shared = avaliarWriteCleanupSnapshot({
      ...limpo,
      sessionActiveCount: 2,
    });
    const forti = avaliarCleanupF2Fortios({
      ...limpo,
      sessionActiveCount: 2,
    });
    expect(forti).toEqual(shared);
    expect(cleanupF2FortiosCompleto(limpo)).toBe(writeCleanupCompleto(limpo));
  });
});
