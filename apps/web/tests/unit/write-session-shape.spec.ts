import { describe, expect, it } from "vitest";
import type { Sc134WriteSession } from "@/lib/automacao/sc134-write-session.js";
import type { F2CmlIosxeWriteSession } from "@/lib/automacao/f2-cml-iosxe-write-session.js";
import type { F2FortiosWriteSession } from "@/lib/automacao/f2-fortios-write-session.js";
import type { AutomationWriteSession } from "@/lib/automacao/write-session-shape.js";

describe("write-session-shape (B-045c)", () => {
  it("aliases SC-134 / F2 CML / F2 Forti aceitam o mesmo shape", () => {
    const row: AutomationWriteSession = {
      id: "00000000-0000-4000-8000-000000000001",
      starts_at: new Date("2026-09-25T12:00:00.000Z"),
      ends_at: new Date("2026-09-25T13:00:00.000Z"),
      status: "ativa",
      authorized_by: "00000000-0000-4000-8000-000000000002",
      justification: "lab-write-session",
      backup_ref: null,
      device_id: "00000000-0000-4000-8000-000000000003",
      created_at: new Date("2026-09-25T12:00:00.000Z"),
      revoked_at: null,
      revoked_by: null,
    };
    // Assignability prove: AutomationWriteSession ≡ aliases vendor.
    const asSc134: Sc134WriteSession = row;
    const asCml: F2CmlIosxeWriteSession = row;
    const asForti: F2FortiosWriteSession = row;
    expect(asSc134.status).toBe("ativa");
    expect(asCml.id).toBe(row.id);
    expect(asForti.device_id).toBe(row.device_id);
  });
});
