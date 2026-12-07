import { describe, it, expect } from "vitest";
import {
  organizationInput,
  environmentInput,
  operationalUnitInput,
  ENVIRONMENT_KINDS,
  SLUG,
} from "../../lib/scope/models.js";

/**
 * T029 · Modelos de escopo (FR-001, FR-002, FR-003).
 *
 * O `slug` compõe o caminho no cofre, então o formato não é preferência de
 * estilo: um slug com barra ou espaço mudaria a árvore de segredos. Por isso
 * os casos abaixo insistem nos caracteres que quebrariam o caminho.
 */
describe("modelos de escopo", () => {
  describe("slug", () => {
    it("aceita minúsculas, dígitos e hífen interno", () => {
      for (const s of ["abc", "org-1", "a1b2c3", "renove-tecnologia"]) {
        expect(SLUG.test(s), s).toBe(true);
      }
    });

    it("recusa o que quebraria o caminho no cofre", () => {
      for (const s of ["ab", "-abc", "abc-", "ABC", "a b", "a/b", "a_b", "a".repeat(41), "açã"]) {
        expect(SLUG.test(s), s).toBe(false);
      }
    });
  });

  describe("organização (FR-001)", () => {
    it("aplica os padrões de retenção e frescor", () => {
      const r = organizationInput.parse({ name: "Renove", slug: "renove" });
      expect(r).toMatchObject({ retentionDays: 90, freshnessLimitHours: 24 });
    });

    it("recusa retenção não positiva", () => {
      expect(
        organizationInput.safeParse({ name: "X Y", slug: "xy1", retentionDays: 0 }).success,
      ).toBe(false);
    });

    it("apara espaço em volta do nome", () => {
      expect(organizationInput.parse({ name: "  Renove  ", slug: "renove" }).name).toBe("Renove");
    });
  });

  describe("ambiente (FR-002)", () => {
    it("o tipo padrão é 'outro' quando não declarado", () => {
      expect(environmentInput.parse({ name: "Lab", slug: "lab" }).kind).toBe("outro");
    });

    it("aceita todos os tipos publicados e recusa qualquer outro", () => {
      for (const kind of ENVIRONMENT_KINDS) {
        expect(environmentInput.safeParse({ name: "Amb", slug: "amb", kind }).success).toBe(true);
      }
      expect(
        environmentInput.safeParse({ name: "Amb", slug: "amb", kind: "producao_2" }).success,
      ).toBe(false);
    });
  });

  describe("unidade operacional (FR-003)", () => {
    it("exige nome com ao menos dois caracteres", () => {
      expect(operationalUnitInput.safeParse({ name: "Sul" }).success).toBe(true);
      expect(operationalUnitInput.safeParse({ name: "S" }).success).toBe(false);
    });
  });
});
