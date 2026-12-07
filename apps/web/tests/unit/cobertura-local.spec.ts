import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { lerCoberturaLocal, type CoberturaLocal } from "@/lib/devices/cobertura-local.js";

function txContagens(valores: string[]): postgres.TransactionSql {
  let passo = 0;
  return (() => {
    const n = valores[passo++] ?? "0";
    return Promise.resolve([{ n }]);
  }) as unknown as postgres.TransactionSql;
}

describe("cobertura local", () => {
  it("formato público não carrega segredo", () => {
    const amostra: CoberturaLocal = {
      dispositivos: 3,
      comVinculoOxidized: 1,
      comColetaNapalm: 2,
      comFalhaNapalmRecente: 0,
      sincronizadosNautobot: 1,
      comCredencial: 2,
      dadosIncompletos: 0,
    };
    expect(JSON.stringify(amostra)).not.toMatch(/password|secret|token/i);
  });

  it("lerCoberturaLocal agrega contagens do escopo", async () => {
    const r = await lerCoberturaLocal(
      txContagens(["5", "2", "4", "1", "3", "4", "1"]),
    );
    expect(r).toEqual({
      dispositivos: 5,
      comVinculoOxidized: 2,
      comColetaNapalm: 4,
      comFalhaNapalmRecente: 1,
      sincronizadosNautobot: 3,
      comCredencial: 4,
      dadosIncompletos: 1,
    });
  });
});
