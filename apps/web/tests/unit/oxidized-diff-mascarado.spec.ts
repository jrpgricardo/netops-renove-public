import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("Oxidized diff mascarado (B-052 UI)", () => {
  it("painel expõe diff mascarado com aviso de não-bruto", () => {
    const fonte = readFileSync(
      join(import.meta.dirname, "../../app/(org)/dispositivos/oxidized-node-painel.tsx"),
      "utf8",
    );
    expect(fonte).toContain("oxidized-diff-mascarado");
    expect(fonte).toContain("Não é o texto bruto");
    expect(fonte).toContain("netops-card");
  });
});
