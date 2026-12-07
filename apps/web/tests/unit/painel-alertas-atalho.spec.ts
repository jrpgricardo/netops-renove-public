import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("painel · alertas (B-053 parcial)", () => {
  it("agrega alertasAbertos e expõe atalho/KPI", () => {
    const lib = readFileSync(join(import.meta.dirname, "../../lib/ops/painel.ts"), "utf8");
    const page = readFileSync(
      join(import.meta.dirname, "../../app/(org)/painel/page.tsx"),
      "utf8",
    );
    expect(lib).toContain("alertasAbertos");
    expect(lib).toContain("state in ('aberto', 'reconhecido')");
    expect(page).toContain('titulo="Alertas"');
    expect(page).toContain('href="/alertas"');
    expect(page).toContain("podeAlertas");
    expect(page).toContain("alertasAbertos");
  });
});
