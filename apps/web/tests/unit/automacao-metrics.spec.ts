import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { metricasDeAutomacao } from "../../lib/automacao/metrics.js";

type TxMock = postgres.TransactionSql;

describe("métricas de automação", () => {
  it("agrega contagens por status", async () => {
    const tx = Object.assign(
      (strings: TemplateStringsArray) => {
        const query = strings.join(" ");
        if (query.includes("group by status")) {
          return [
            { status: "rascunho", total: 3 },
            { status: "aguardando_aprovacao", total: 1 },
          ];
        }
        return [];
      },
      {},
    ) as unknown as TxMock;

    const metricas = await metricasDeAutomacao(tx);

    expect(metricas).toEqual([
      { status: "rascunho", total: 3 },
      { status: "aguardando_aprovacao", total: 1 },
    ]);
  });
});
