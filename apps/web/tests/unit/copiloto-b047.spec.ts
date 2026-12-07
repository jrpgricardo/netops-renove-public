import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../..");

describe("B-047 · workspace Copiloto galeria", () => {
  it("página marca ambiente seguro e tokens NOC", () => {
    const page = readFileSync(join(RAIZ, "app/(org)/copiloto/page.tsx"), "utf8");
    expect(page).toContain("copiloto-ambiente-seguro");
    expect(page).toContain("netops-card");
    expect(page).toContain("sem escrita");
  });

  it("chat reforça somente leitura na composição", () => {
    const chat = readFileSync(join(RAIZ, "components/copilot/copilot-chat.tsx"), "utf8");
    expect(chat).toContain("não executa mudança");
    expect(chat).toContain("Pergunte sobre este ambiente");
  });
});
