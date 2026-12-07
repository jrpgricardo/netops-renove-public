import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PAINEL = join(
  import.meta.dirname,
  "../../app/(org)/dispositivos/dispositivos-painel.tsx",
);
const PERFIL = join(
  import.meta.dirname,
  "../../app/(org)/dispositivos/[id]/dispositivo-perfil.tsx",
);

describe("UX-R jornada READ RouterOS", () => {
  it("cartão separa sucesso/erro e badges de identidade", () => {
    const fonte = readFileSync(PAINEL, "utf8");
    expect(fonte).toContain("dispositivos-feedback-sucesso");
    expect(fonte).toContain('role="alert"');
    expect(fonte).toContain("[IDENTIDADE PENDENTE]");
    expect(fonte).toContain("[IDENTIDADE CONFIRMADA]");
    expect(fonte).toContain("Campo não coletado");
    expect(fonte).toContain("identidade-sem-permissao");
    expect(fonte).toContain("Cadastro");
    expect(fonte).toContain("dispositivos-vazio");
  });

  it("perfil distingue identidade pendente de confirmada", () => {
    const fonte = readFileSync(PERFIL, "utf8");
    expect(fonte).toContain("[IDENTIDADE PENDENTE]");
    expect(fonte).toContain("[IDENTIDADE CONFIRMADA]");
  });
});
