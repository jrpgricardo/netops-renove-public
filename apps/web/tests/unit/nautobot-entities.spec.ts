import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import {
  upsertInterfaces,
  upsertIps,
  upsertPlatforms,
  upsertRacks,
} from "@/lib/sync/nautobot-entities.js";

function txSpy(): { tx: postgres.TransactionSql; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const tx = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push([strings.join("?"), ...values]);
    if (strings.join("").includes("from device")) {
      return Promise.resolve([{ id: "local-dev-1" }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  return { tx, calls };
}

const escopo = {
  orgId: "11111111-1111-1111-1111-111111111111",
  environmentId: "22222222-2222-2222-2222-222222222222",
};

describe("upsert entidades Nautobot ampliadas", () => {
  it("upsertInterfaces grava campos sanitizados", async () => {
    const { tx, calls } = txSpy();
    const n = await upsertInterfaces(tx, escopo, [
      {
        id: "if-1",
        name: "eth0",
        device_nautobot_id: "nb-dev",
        enabled: true,
        mtu: 1500,
        mac_address: "aa:bb",
        type_label: "1000base-t",
      },
    ]);
    expect(n).toBe(1);
    expect(calls.some((c) => String(c[0]).includes("nautobot_interface"))).toBe(true);
  });

  it("upsertIps/racks/platforms ignoram itens sem id", async () => {
    const { tx } = txSpy();
    expect(await upsertIps(tx, escopo, [{ id: "", address: "10.0.0.1" }])).toBe(0);
    expect(await upsertRacks(tx, escopo, [{ id: "r1", name: "" }])).toBe(0);
    expect(await upsertPlatforms(tx, escopo, [{ id: "p1", name: "ios" }])).toBe(1);
  });
});
