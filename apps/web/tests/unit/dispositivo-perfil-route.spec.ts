import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../..");

describe("B-044 · rota de perfil de dispositivo", () => {
  it("expõe página /dispositivos/[id] com device.read e painéis operacionais", () => {
    const page = readFileSync(join(RAIZ, "app/(org)/dispositivos/[id]/page.tsx"), "utf8");
    expect(page).toContain("device.read");
    expect(page).toContain("buscarDispositivo");
    expect(page).toContain("DispositivoPerfil");
  });

  it("lista aponta para o perfil dedicado", () => {
    const lista = readFileSync(
      join(RAIZ, "app/(org)/dispositivos/dispositivos-painel.tsx"),
      "utf8",
    );
    expect(lista).toContain("`/dispositivos/${d.id}`");
    expect(lista).toContain("Abrir perfil");
  });

  it("perfil reutiliza painéis Oxidized/NAPALM/diagnóstico sem inventar métricas", () => {
    const perfil = readFileSync(
      join(RAIZ, "app/(org)/dispositivos/[id]/dispositivo-perfil.tsx"),
      "utf8",
    );
    expect(perfil).toContain("OxidizedNodePainel");
    expect(perfil).toContain("NapalmFactsPainel");
    expect(perfil).toContain("DiagnosticoPainel");
    expect(perfil).toContain("LinhaTempoPainel");
  });
});
