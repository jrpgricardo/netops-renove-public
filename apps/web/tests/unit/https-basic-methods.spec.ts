import { describe, it, expect } from "vitest";
import {
  assertSecretShape,
  InvalidSecretError,
  vaultDataForMethod,
  isMultiFieldMethod,
  METHODS,
} from "@/lib/vault/methods.js";

describe("https_basic (B-034)", () => {
  it("valida username+password e monta dados do cofre", () => {
    expect(isMultiFieldMethod("https_basic")).toBe(true);
    expect(() =>
      assertSecretShape("https_basic", { username: "ro-lab", password: "senha-sintetica-12" }),
    ).not.toThrow();
    expect(vaultDataForMethod("https_basic", { username: "ro-lab", password: "senha-sintetica-12" })).toEqual({
      username: "ro-lab",
      password: "senha-sintetica-12",
    });
  });

  it("recusa forma inválida sem ecoar valor", () => {
    expect(() => assertSecretShape("https_basic", "nao-objeto")).toThrow(InvalidSecretError);
    expect(() => assertSecretShape("https_basic", { username: "", password: "senha-sintetica-12" })).toThrow(
      InvalidSecretError,
    );
    expect(() => assertSecretShape("https_basic", { username: "ro", password: "curta" })).toThrow(
      InvalidSecretError,
    );
  });

  it("rótulo menciona Basic Auth / RouterOS", () => {
    expect(METHODS.https_basic.label.toLowerCase()).toMatch(/basic|routeros/);
  });
});
