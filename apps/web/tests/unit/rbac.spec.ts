import { describe, it, expect } from "vitest";
import { MATRIX, ROLES, ACTIONS, NONEXISTENT_ACTIONS, type Role } from "@netops/contracts";
import { decide } from "../../lib/rbac/engine.js";

/**
 * T022 · Matriz de RBAC percorrida INTEIRA (FR-010, SR-003).
 *
 * Para cada célula negada existe um caso negativo. É o que a seção de Qualidade
 * da Constitution exige para risco crítico, e é o que impede a matriz de
 * divergir silenciosamente de contracts/rbac-matrix.md.
 */
const unrestricted = (role: Role) => ({ role, unitRestriction: [] as const });

describe("motor de RBAC", () => {
  it("percorre toda a matriz: permitido onde declarado, negado onde não", () => {
    for (const action of ACTIONS) {
      for (const role of ROLES) {
        const expected = MATRIX[action].has(role);
        const d = decide(unrestricted(role), action);
        expect(d.allowed, `${role} × ${action}`).toBe(expected);
        if (!expected && !d.allowed) expect(d.reason).toBe("perfil_sem_permissao");
      }
    }
  });

  it("nega por padrão ação desconhecida, para todos os perfis", () => {
    for (const role of ROLES) {
      const d = decide(unrestricted(role), "acao.que.ninguem.declarou");
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.reason).toBe("acao_desconhecida");
    }
  });

  it("as ações que NÃO EXISTEM não estão na matriz e são negadas", () => {
    for (const action of NONEXISTENT_ACTIONS) {
      expect(action in MATRIX, `${action} não deve existir na matriz`).toBe(false);
      for (const role of ROLES) {
        expect(decide(unrestricted(role), action).allowed).toBe(false);
      }
    }
  });

  it("restrição por unidade filtra EM ADIÇÃO ao perfil, nunca amplia", () => {
    const eng = { role: "engenheiro" as const, unitRestriction: ["unit-1"] };
    expect(decide(eng, "credential.create", { operationalUnitId: "unit-1" }).allowed).toBe(true);
    const fora = decide(eng, "credential.create", { operationalUnitId: "unit-2" });
    expect(fora.allowed).toBe(false);
    if (!fora.allowed) expect(fora.reason).toBe("fora_da_unidade");

    // Restrição não concede o que o perfil não tem.
    const leitor = { role: "leitor" as const, unitRestriction: ["unit-1"] };
    expect(decide(leitor, "credential.create", { operationalUnitId: "unit-1" }).allowed).toBe(false);
  });

  it("lista de restrição vazia significa sem restrição, não sem acesso", () => {
    expect(decide(unrestricted("engenheiro"), "credential.create").allowed).toBe(true);
  });
});
