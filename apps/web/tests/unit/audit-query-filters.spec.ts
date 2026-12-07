import { describe, expect, it } from "vitest";
import { auditFilter } from "@/lib/audit/query.js";

describe("auditFilter device_id / site (PRD exportação)", () => {
  it("aceita deviceId uuid e site texto", () => {
    const parsed = auditFilter.safeParse({
      deviceId: "11111111-2222-3333-4444-555555555555",
      site: "DC-SP",
      limit: 10,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.deviceId).toBe("11111111-2222-3333-4444-555555555555");
      expect(parsed.data.site).toBe("DC-SP");
    }
  });

  it("rejeita deviceId inválido", () => {
    const parsed = auditFilter.safeParse({ deviceId: "nao-uuid", limit: 10 });
    expect(parsed.success).toBe(false);
  });

  it("rejeita site vazio", () => {
    const parsed = auditFilter.safeParse({ site: "", limit: 10 });
    expect(parsed.success).toBe(false);
  });

  it("omite filtros quando ausentes", () => {
    const parsed = auditFilter.safeParse({ limit: 5 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.deviceId).toBeUndefined();
      expect(parsed.data.site).toBeUndefined();
    }
  });
});
