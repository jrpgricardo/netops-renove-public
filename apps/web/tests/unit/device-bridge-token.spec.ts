import { describe, expect, it } from "vitest";
import { tokenDaPonteDispositivo } from "@/lib/devices/secret-bridge.js";

describe("token da ponte de dispositivo", () => {
  it("prefere o token dedicado da ADR-0019", () => {
    expect(
      tokenDaPonteDispositivo({
        BAO_TOKEN: "app",
        BAO_DEVICE_BRIDGE_TOKEN: "ponte",
      }),
    ).toBe("ponte");
  });

  it("sem token dedicado usa o da aplicação", () => {
    expect(tokenDaPonteDispositivo({ BAO_TOKEN: "app", BAO_DEVICE_BRIDGE_TOKEN: "  " })).toBe(
      "app",
    );
  });
});
