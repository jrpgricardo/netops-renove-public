import { describe, it, expect } from "vitest";
import {
  hashPassword,
  WeakPasswordError,
  backoffMinutes,
} from "../../lib/auth/authenticate.js";

/**
 * Parte de T030. A lógica de sessão de banco é exercitada em integração; aqui
 * ficam as regras puras que não precisam de banco.
 */
describe("política de senha (FR-005)", () => {
  it("recusa segredo com menos de 12 caracteres antes de gastar hash", async () => {
    await expect(hashPassword("curta123")).rejects.toThrow(WeakPasswordError);
    expect(await hashPassword("12-caracteres-ok")).toMatch(/^\$argon2id\$/);
  });

  it("produz Argon2id verificável", async () => {
    const h = await hashPassword("12-caracteres-ok");
    const { verify } = await import("@node-rs/argon2");
    expect(await verify(h, "12-caracteres-ok")).toBe(true);
    expect(await verify(h, "outro")).toBe(false);
  });
});

describe("bloqueio progressivo (FR-005)", () => {
  it("não bloqueia nas primeiras 4 falhas", () => {
    for (let n = 1; n <= 4; n++) expect(backoffMinutes(n)).toBe(0);
  });

  it("bloqueia na 5ª falha e progride 1, 2, 4, 8 minutos", () => {
    expect(backoffMinutes(5)).toBe(1);
    expect(backoffMinutes(6)).toBe(2);
    expect(backoffMinutes(7)).toBe(4);
    expect(backoffMinutes(8)).toBe(8);
  });

  it("teto de 15 minutos, por muitas tentativas que venham depois", () => {
    expect(backoffMinutes(9)).toBe(15);
    expect(backoffMinutes(50)).toBe(15);
  });
});
