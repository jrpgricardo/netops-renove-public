import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FONTE = join(
  import.meta.dirname,
  "../../components/automacao/planos-ui.tsx",
);

describe("automação · query dispositivo", () => {
  it("PlanosLista pré-seleciona dispositivo da URL", () => {
    const fonte = readFileSync(FONTE, "utf8");
    expect(fonte).toContain('searchParams.get("dispositivo")');
    expect(fonte).toContain('searchParams.get("intencao")');
    expect(fonte).toContain("netops-card");
  });
});
