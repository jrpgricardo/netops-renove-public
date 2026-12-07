import { describe, expect, it } from "vitest";

import {
  livePrecheckAutorizado,
  livePrecheckEnvLigado,
  NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV,
} from "../../lib/automacao/routeros-vlan-live-precheck.js";

describe("routeros vlan live precheck gate", () => {
  it("env desligado por padrão", () => {
    expect(livePrecheckEnvLigado({})).toBe(false);
    expect(livePrecheckEnvLigado({ [NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV]: "0" })).toBe(false);
  });

  it("env=1 sozinho não autoriza live sem sessão SC-134", () => {
    expect(
      livePrecheckAutorizado(
        { [NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV]: "1" },
        { sc134_write_authorized: false },
      ),
    ).toBe(false);
    expect(
      livePrecheckAutorizado({ [NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV]: "1" }, null),
    ).toBe(false);
  });

  it("env=1 e sessão SC-134 autorizam live", () => {
    expect(
      livePrecheckAutorizado(
        { [NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV]: "1" },
        { sc134_write_authorized: true },
      ),
    ).toBe(true);
  });
});
