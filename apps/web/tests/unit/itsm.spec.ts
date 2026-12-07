import { afterEach, describe, expect, it } from "vitest";
import { itsmPushHabilitado, rotuloCampoTicketItsm } from "@/lib/ops/itsm.js";

describe("ITSM opcional", () => {
  const prev = process.env.NETOPS_ITSM_ENABLED;
  afterEach(() => {
    if (prev === undefined) delete process.env.NETOPS_ITSM_ENABLED;
    else process.env.NETOPS_ITSM_ENABLED = prev;
  });

  it("desligado por padrão", () => {
    delete process.env.NETOPS_ITSM_ENABLED;
    expect(itsmPushHabilitado()).toBe(false);
    expect(rotuloCampoTicketItsm()).toMatch(/push desligado/i);
  });

  it("liga só com true explícito", () => {
    process.env.NETOPS_ITSM_ENABLED = "true";
    expect(itsmPushHabilitado()).toBe(true);
    expect(rotuloCampoTicketItsm()).toMatch(/push habilitado/i);
  });
});
