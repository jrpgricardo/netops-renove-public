import { describe, it, expect } from "vitest";
import { redact, UndeclaredActionError, ALLOWED_FIELDS } from "../../lib/audit/redact.js";

/**
 * Complementa T016/T022: a redação por lista de permissão precisa falhar
 * FECHADA. Um campo não declarado some; uma ação não declarada levanta erro.
 */
describe("redação por lista de permissão", () => {
  it("mantém só o que a ação declara", () => {
    const out = redact("credential.create", {
      credential_id: "c1",
      alias: "roteador-borda",
      auth_method: "ssh_password",
      owner_user_id: "u1",
      // Nada abaixo é declarado — e nada abaixo pode chegar à trilha.
      password: "hunter2",
      secret_value: "AKIA...",
      token: "bao-abc",
    });
    expect(out).toEqual({
      credential_id: "c1",
      alias: "roteador-borda",
      auth_method: "ssh_password",
      owner_user_id: "u1",
    });
  });

  it("um campo não declarado some, mesmo com nome inocente", () => {
    const out = redact("user.create", { login: "ana", user_id: "u1", observacao: "senha: x" });
    expect(Object.keys(out).sort()).toEqual(["login", "user_id"]);
  });

  it("ação não declarada levanta erro em vez de gravar cru", () => {
    expect(() => redact("acao.nova.sem.declaracao", { x: 1 })).toThrow(UndeclaredActionError);
  });

  it("descarta objeto aninhado, que é por onde um segredo entraria sem declaração", () => {
    const out = redact("user.create", { login: { toString: () => "ana" }, user_id: "u1" });
    expect(out).toEqual({ user_id: "u1" });
  });

  it("toda ação declarada tem lista definida, ainda que vazia", () => {
    for (const [action, fields] of Object.entries(ALLOWED_FIELDS)) {
      expect(Array.isArray(fields), action).toBe(true);
    }
  });
});
