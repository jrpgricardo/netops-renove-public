import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import {
  lerRelatorioAutomacao,
  lerRelatorioCobertura,
  lerRelatorioMudancas,
} from "@/lib/ops/relatorios.js";

function txFila(respostas: unknown[][]): postgres.TransactionSql {
  let passo = 0;
  return (() => {
    const r = respostas[passo++] ?? [{ n: "0" }];
    return Promise.resolve(r);
  }) as unknown as postgres.TransactionSql;
}

describe("relatórios PRD §10 (somente leitura)", () => {
  it("lerRelatorioCobertura devolve campos sem segredo", async () => {
    const tx = txFila([
      [{ n: "4" }],
      [{ n: "2" }],
      [{ n: "1" }],
      [{ n: "0" }],
      [{ n: "3" }],
      [{ n: "2" }],
      [{ n: "1" }],
    ]);
    const r = await lerRelatorioCobertura(tx);
    expect(r.dispositivos).toBe(4);
    expect(r.sincronizadosNautobot).toBe(3);
    expect(r.comCredencial).toBe(2);
    expect(r.dadosIncompletos).toBe(1);
    expect(JSON.stringify(r)).not.toMatch(/password|secret|token/i);
  });

  it("lerRelatorioMudancas agrega por site e dispositivo", async () => {
    const tx = txFila([
      [{ n: "5", alto: "2" }],
      [{ chave: "DC-SP", total: 3 }],
      [{ chave: "dev-1", total: 4 }],
    ]);
    const r = await lerRelatorioMudancas(tx, {
      de: new Date("2026-01-01T00:00:00Z"),
      ate: new Date("2026-02-01T00:00:00Z"),
    });
    expect(r.total).toBe(5);
    expect(r.altoRisco).toBe(2);
    expect(r.porSite[0]?.chave).toBe("DC-SP");
    expect(r.porDispositivo[0]?.total).toBe(4);
  });

  it("lerRelatorioAutomacao calcula taxa de sucesso", async () => {
    const tx = txFila([
      [
        { status: "aprovado", total: 2 },
        { status: "em_execucao", total: 1 },
      ],
      [{ total: 10, sucessos: 8, falhas: 2, duracao_media: 1500.4 }],
    ]);
    const r = await lerRelatorioAutomacao(tx, {
      de: new Date("2026-01-01T00:00:00Z"),
      ate: new Date("2026-02-01T00:00:00Z"),
    });
    expect(r.execucoes).toBe(10);
    expect(r.sucessos).toBe(8);
    expect(r.taxaSucessoPercent).toBe(80);
    expect(r.duracaoMediaMs).toBe(1500);
    expect(r.planosPorStatus).toHaveLength(2);
  });
});
