import { describe, it, expect } from "vitest";
import { derivarEscopo, houveDivergencia } from "@/lib/identity/scope-from-identity.js";

/**
 * T141 · O escopo vem da identidade VERIFICADA, nunca da alegação (FR-020, SR-005).
 *
 * O ataque que estes casos fecham é simples: um worker comprometido alega o par
 * de outra organização e planta registro na trilha dela. Se a ingestão
 * acreditasse na alegação, a trilha — que não permite apagar — passaria a
 * carregar mentira permanente sobre um tenant que nunca foi tocado.
 */
const identidade = { name: "worker-1", subjectDn: "CN=worker-1", allowedActions: ["audit.ingest"] } as never;

describe("derivação de escopo na ingestão", () => {
  it("sem escopo verificável e sem alegação: escopo de sistema", () => {
    const e = derivarEscopo(identidade, null, {});
    expect(e.orgId).toBeNull();
    expect(e.environmentId).toBeNull();
    expect(e.origem).toBe("sistema_nao_verificavel");
    expect(houveDivergencia(e)).toBe(false);
  });

  it("alegação sem verificação: vai para sistema, JAMAIS para o alegado", () => {
    const e = derivarEscopo(identidade, null, {
      claimedOrgId: "org-vitima",
      claimedEnvironmentId: "env-prod",
    });
    expect(e.orgId).toBeNull();
    expect(e.origem).toBe("sistema_divergencia");
    expect(e.divergencia).toEqual({ claimedOrgId: "org-vitima", claimedEnvironmentId: "env-prod" });
  });

  it("alegação coincidente com o verificado: grava no par verificado", () => {
    const e = derivarEscopo(identidade, { orgId: "org-a", environmentId: "env-a" }, {
      claimedOrgId: "org-a",
      claimedEnvironmentId: "env-a",
    });
    expect(e).toEqual({ orgId: "org-a", environmentId: "env-a", origem: "verificado" });
  });

  it("alegação divergente NÃO cai no verificado — cair nele esconderia a tentativa", () => {
    const e = derivarEscopo(identidade, { orgId: "org-a", environmentId: "env-a" }, {
      claimedOrgId: "org-b",
      claimedEnvironmentId: "env-a",
    });
    expect(e.orgId).toBeNull();
    expect(e.environmentId).toBeNull();
    expect(houveDivergencia(e)).toBe(true);
    expect(e.divergencia?.claimedOrgId).toBe("org-b");
  });

  it("divergência apenas no ambiente também é divergência", () => {
    const e = derivarEscopo(identidade, { orgId: "org-a", environmentId: "env-a" }, {
      claimedOrgId: "org-a",
      claimedEnvironmentId: "env-prod",
    });
    expect(e.origem).toBe("sistema_divergencia");
  });
});
