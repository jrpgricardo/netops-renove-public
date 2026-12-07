import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");

describe("raio de impacto", () => {
  it("o detalhe do incidente lê o raio no mesmo GET", () => {
    const rota = readFileSync(join(ROOT, "app/api/incidents/[id]/route.ts"), "utf8");
    const tela = readFileSync(join(ROOT, "app/(org)/incidentes/[id]/incidente-detalhe.tsx"), "utf8");
    expect(rota).toContain("lerRaioDeImpacto");
    expect(tela).toContain('data-testid="blast-radius"');
    expect(tela).toContain("não está ligado a um dispositivo");
  });
});
