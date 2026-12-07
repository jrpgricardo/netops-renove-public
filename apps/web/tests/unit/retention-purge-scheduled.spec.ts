import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { executarRetentionPurge } from "../../lib/retention/purge-scheduled.js";

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

function txFromHandler(handler: (strings: TemplateStringsArray) => unknown): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("executarRetentionPurge (retention_purge)", () => {
  it("é no-op (sem auditoria) quando a função SQL devolve zero", async () => {
    const tx = txFromHandler((strings) => {
      if (strings.join(" ").includes("purge_batfish_config_texts_due")) return [{ n: 0 }];
      // Se auditar, cairia numa query inesperada e falharia o handler.
      throw new Error(`query inesperada: ${strings.join(" ")}`);
    });
    await expect(executarRetentionPurge(tx)).resolves.toBeUndefined();
  });

  it("audita retention.purge quando a função limpa N>0 configs", async () => {
    const queries: string[] = [];
    const tx = txFromHandler((strings) => {
      const q = strings.join(" ");
      queries.push(q);
      if (q.includes("purge_batfish_config_texts_due")) return [{ n: 3 }];
      if (q.includes("insert into audit_log")) return [];
      throw new Error(`query inesperada: ${q}`);
    });
    await expect(executarRetentionPurge(tx)).resolves.toBeUndefined();
    expect(queries.some((q) => q.includes("purge_batfish_config_texts_due"))).toBe(true);
    expect(queries.some((q) => q.includes("insert into audit_log"))).toBe(true);
  });
});
