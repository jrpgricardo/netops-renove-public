import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DomainError } from "@/lib/api/session.js";
import {
  BATFISH_CONFIG_MAX_CHARS,
  BATFISH_CONFIG_MAX_HOSTS,
  LIMITACAO_MOTOR_AUSENTE,
  estadoGate,
  normalizarConfigTexts,
  type ValidacaoBatfish,
} from "@/lib/ops/batfish.js";
import { ACTIONS, MATRIX } from "@netops/contracts";

const RAIZ = join(import.meta.dirname, "../../../..");

describe("0061 Batfish offline", () => {
  it("ACTIONS e MATRIX incluem batfish.*", () => {
    for (const a of ["batfish.read", "batfish.snapshot.create", "batfish.validate"] as const) {
      expect(ACTIONS.includes(a)).toBe(true);
      expect(MATRIX[a]?.has("engenheiro")).toBe(true);
    }
    expect(MATRIX["batfish.read"]?.has("analista_noc")).toBe(true);
    expect(MATRIX["batfish.validate"]?.has("analista_noc")).toBe(false);
  });

  it("migração 0072 e limitações honestas sem motor", () => {
    const sql = readFileSync(
      join(RAIZ, "db/migrations/0072_batfish_workspace.sql"),
      "utf8",
    );
    expect(sql).toContain("motor_ausente");
    expect(sql).toContain("batfish_validation");
    expect(LIMITACAO_MOTOR_AUSENTE.toLowerCase()).toContain("não substitui");
    const motor = readFileSync(join(RAIZ, "apps/web/lib/ops/batfish-motor.ts"), "utf8");
    expect(motor).toContain("motor_ausente");
    expect(motor).toContain("lab_fixture");
  });

  it("normalizarConfigTexts rejeita overflow (não clipa)", () => {
    expect(normalizarConfigTexts({ a: "hostname a\n" })).toEqual({ a: "hostname a\n" });
    expect(() =>
      normalizarConfigTexts({ a: "x".repeat(BATFISH_CONFIG_MAX_CHARS + 1) }),
    ).toThrow(DomainError);
    const muitos: Record<string, string> = {};
    for (let i = 0; i < BATFISH_CONFIG_MAX_HOSTS + 1; i++) {
      muitos[`h${i}`] = `hostname h${i}\n`;
    }
    expect(() => normalizarConfigTexts(muitos)).toThrow(DomainError);
    try {
      normalizarConfigTexts({ a: "x".repeat(BATFISH_CONFIG_MAX_CHARS + 1) });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).status).toBe(413);
      expect((e as DomainError).code).toBe("config_texts_excede_limite");
    }
  });

  it("estadoGate trata motor ausente como indisponível", () => {
    const ultima: ValidacaoBatfish = {
      id: "v1",
      workspaceId: "w1",
      snapshotId: "s1",
      caseKind: "reachability",
      outcome: "motor_ausente",
      limitations: LIMITACAO_MOTOR_AUSENTE,
      summary: "x",
      caseParams: {},
      planId: null,
      createdBy: "u1",
      createdAt: new Date().toISOString(),
    };
    expect(estadoGate(false, ultima)).toBe("inativo");
    expect(estadoGate(true, ultima)).toBe("indisponivel");
    expect(estadoGate(true, { ...ultima, outcome: "falha" })).toBe("bloqueado");
    expect(estadoGate(true, { ...ultima, outcome: "sucesso" })).toBe("liberado");
  });
});
