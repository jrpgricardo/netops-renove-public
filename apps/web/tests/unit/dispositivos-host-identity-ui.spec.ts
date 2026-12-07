/**
 * D-B-08 — botão "Confirmar identidade" gated por `device.host_identity.confirm`,
 * não por carona de `device.validate` / `device.update`.
 *
 * Sem jsdom: leitura estática da fonte (padrão org-nav / planos-ui).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(import.meta.dirname, "../..");
const page = readFileSync(join(RAIZ, "app/(org)/dispositivos/page.tsx"), "utf8");
const painel = readFileSync(
  join(RAIZ, "app/(org)/dispositivos/dispositivos-painel.tsx"),
  "utf8",
);
const types = readFileSync(join(RAIZ, "app/(org)/dispositivos/types.ts"), "utf8");

describe("D-B-08 — UI confirm host identity", () => {
  it("página popula podeConfirmarIdentidade via decide(device.host_identity.confirm)", () => {
    expect(types).toMatch(/podeConfirmarIdentidade:\s*boolean/);
    expect(page).toMatch(
      /podeConfirmarIdentidade:\s*decide\(perfil,\s*"device\.host_identity\.confirm"\)\.allowed/,
    );
  });

  it("painel gateia o botão só com podeConfirmarIdentidade", () => {
    // Ternário ou && — ambos gateiam só pela permissão dedicada.
    expect(painel).toMatch(
      /permissoes\.podeConfirmarIdentidade\s*(\?|&&)/,
    );
    expect(painel).toContain("Confirmar identidade do equipamento");
    expect(painel).not.toMatch(
      /\(permissoes\.podeValidar\s*\|\|\s*permissoes\.podeAtualizar\)\s*&&/,
    );
  });
});
