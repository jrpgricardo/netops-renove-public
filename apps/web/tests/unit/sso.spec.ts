import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ssoLigado } from "@/lib/auth/sso.js";

describe("SSO opcional", () => {
  it("fica desligado sem o par id e segredo", () => {
    expect(ssoLigado({})).toEqual({ google: false, microsoft: false });
    expect(ssoLigado({ NETOPS_SSO_GOOGLE_CLIENT_ID: "abc" })).toEqual({
      google: false,
      microsoft: false,
    });
  });

  it("liga o provedor só com id e segredo", () => {
    expect(
      ssoLigado({
        NETOPS_SSO_GOOGLE_CLIENT_ID: "id",
        NETOPS_SSO_GOOGLE_CLIENT_SECRET: "valor-de-teste",
        NETOPS_SSO_MICROSOFT_CLIENT_ID: " ",
        NETOPS_SSO_MICROSOFT_CLIENT_SECRET: "x",
      }),
    ).toEqual({ google: true, microsoft: false });
  });

  it("a página de login não grava segredo", () => {
    const page = readFileSync(join(import.meta.dirname, "../../app/(auth)/login/page.tsx"), "utf8");
    expect(page).toContain("ssoLigado");
    expect(page).not.toMatch(/CLIENT_SECRET\s*=\s*["']/);
  });
});
