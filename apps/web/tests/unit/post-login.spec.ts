import { describe, expect, it } from "vitest";
import {
  isAllowedPostLoginHref,
  isBrowserLoginClient,
  resolvePostLoginDestination,
  PATH_HOME_ESCOPO,
  PATH_SELETOR_ESCOPO,
  PATH_SEM_ESCOPO,
} from "../../lib/auth/post-login.js";

describe("post-login (Inc 4.1 D1/B-005)", () => {
  it("resolve destinos 0 / 1 / N", () => {
    expect(resolvePostLoginDestination([])).toEqual({
      kind: "sem_escopo",
      path: PATH_SEM_ESCOPO,
    });
    expect(
      resolvePostLoginDestination([{ org_id: "o1", environment_id: "e1" }]),
    ).toEqual({
      kind: "escopo_unico",
      path: PATH_HOME_ESCOPO,
      orgId: "o1",
      environmentId: "e1",
    });
    expect(
      resolvePostLoginDestination([
        { org_id: "o1", environment_id: "e1" },
        { org_id: "o1", environment_id: "e2" },
      ]),
    ).toEqual({ kind: "seletor", path: PATH_SELETOR_ESCOPO });
  });

  it("detecta cliente browser vs API", () => {
    expect(
      isBrowserLoginClient(
        new Request("http://x/api/auth/login", {
          headers: { "content-type": "application/x-www-form-urlencoded" },
        }),
      ),
    ).toBe(true);
    expect(
      isBrowserLoginClient(
        new Request("http://x/api/auth/login", {
          headers: { "X-NetOps-Client": "browser" },
        }),
      ),
    ).toBe(true);
    expect(
      isBrowserLoginClient(
        new Request("http://x/api/auth/login", {
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "X-NetOps-Client": "api",
          },
        }),
      ),
    ).toBe(false);
    expect(
      isBrowserLoginClient(
        new Request("http://x/api/auth/login", {
          headers: { "content-type": "application/json", accept: "application/json" },
        }),
      ),
    ).toBe(false);
  });

  it("isAllowedPostLoginHref bloqueia open-redirect", () => {
    const origin = "http://127.0.0.1:3100";
    expect(isAllowedPostLoginHref("/painel", origin)).toBe(true);
    expect(isAllowedPostLoginHref("/escopo", origin)).toBe(true);
    expect(isAllowedPostLoginHref("/sem-escopo", origin)).toBe(true);
    expect(isAllowedPostLoginHref(`${origin}/painel`, origin)).toBe(true);
    expect(isAllowedPostLoginHref("//evil.example/painel", origin)).toBe(false);
    expect(isAllowedPostLoginHref("https://evil.example/painel", origin)).toBe(false);
    expect(isAllowedPostLoginHref("/login", origin)).toBe(false);
    expect(isAllowedPostLoginHref("/painel/../login", origin)).toBe(false);
    expect(isAllowedPostLoginHref("/ambientes", origin)).toBe(false);
  });
});
