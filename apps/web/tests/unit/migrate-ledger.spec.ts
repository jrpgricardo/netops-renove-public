import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  decidirReexecucao,
  prefixosDuplicados,
  sha256Texto,
} from "../../lib/db/migrate-ledger.js";

describe("ledger de migrações", () => {
  it("checksum muda quando o texto muda", () => {
    expect(sha256Texto("a")).not.toBe(sha256Texto("b"));
    expect(sha256Texto("a")).toHaveLength(64);
  });

  it("decide aplicar, selar, pular ou divergir", () => {
    expect(decidirReexecucao({
      aplicada: false,
      checksumGuardado: null,
      checksumAtual: "abc",
    })).toBe("aplicar");
    expect(decidirReexecucao({
      aplicada: true,
      checksumGuardado: null,
      checksumAtual: "abc",
    })).toBe("selar");
    expect(decidirReexecucao({
      aplicada: true,
      checksumGuardado: "abc",
      checksumAtual: "abc",
    })).toBe("pular");
    expect(decidirReexecucao({
      aplicada: true,
      checksumGuardado: "abc",
      checksumAtual: "def",
    })).toBe("divergiu");
  });

  it("os arquivos 0001–0055 não repetem prefixo", () => {
    const dir = join(import.meta.dirname, "../../../../db/migrations");
    const arquivos = readdirSync(dir).filter((f) => f.endsWith(".sql"));
    expect(prefixosDuplicados(arquivos)).toEqual([]);
    expect(arquivos.some((f) => f.startsWith("0055_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0056_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0057_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0058_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0059_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0060_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0061_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0062_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0063_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0064_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0065_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0066_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0067_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0068_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0069_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0070_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0071_"))).toBe(true);
    expect(arquivos.some((f) => f.startsWith("0072_"))).toBe(true);
  });

  it("0063 grava a intenção de rollback e não reescreve a 0062", () => {
    const dir = join(import.meta.dirname, "../../../../db/migrations");
    const nova = readFileSync(join(dir, "0063_automation_rollback_intent.sql"), "utf8");
    const anterior = readFileSync(join(dir, "0062_write_session_expirada.sql"), "utf8");
    expect(nova).toMatch(/UNIQUE \(execution_id\)/);
    expect(nova).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(nova).toMatch(/'pendente'/);
    expect(nova).toMatch(/'tentativa_iniciada'/);
    expect(nova).toMatch(/'launch_confirmado'/);
    expect(nova).toMatch(/'resultado_incerto'/);
    expect(nova).toMatch(/'recusa_definitiva'/);
    const tabela = nova.slice(nova.indexOf("CREATE TABLE"), nova.indexOf("COMMENT ON TABLE"));
    expect(tabela).not.toMatch(/token|authorization|secret|extra_vars/i);
    expect(anterior).not.toMatch(/automation_rollback_intent/);
  });

  it("0064 só lista intenções sem desfecho e não reescreve a 0063", () => {
    const dir = join(import.meta.dirname, "../../../../db/migrations");
    const nova = readFileSync(join(dir, "0064_rollback_intent_leitura.sql"), "utf8");
    const anterior = readFileSync(join(dir, "0063_automation_rollback_intent.sql"), "utf8");
    expect(nova).toMatch(/list_rollback_intents_sem_desfecho/);
    expect(nova).toMatch(/SECURITY DEFINER/);
    expect(nova).not.toMatch(/\b(insert|update|delete)\b/i);
    expect(anterior).not.toMatch(/list_rollback_intents_sem_desfecho/);
  });

  it("0060 admite motor_unavailable e não reescreve a 0058", () => {
    const dir = join(import.meta.dirname, "../../../../db/migrations");
    const nova = readFileSync(join(dir, "0060_audit_catalog_motor_unavailable.sql"), "utf8");
    const anterior = readFileSync(join(dir, "0058_audit_execution_rollback_action.sql"), "utf8");
    expect(nova).toMatch(/automation\.catalog\.motor_unavailable/);
    expect(nova).toMatch(/automation\.execution\.rollback/);
    expect(anterior).not.toMatch(/motor_unavailable/);
  });

  it("prefixo duplicado é nomeado", () => {
    expect(prefixosDuplicados([
      "0055_a.sql",
      "0055_b.sql",
      "0056_c.sql",
    ])).toEqual(["0055: 0055_a.sql, 0055_b.sql"]);
  });
});
