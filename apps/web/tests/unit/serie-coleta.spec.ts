import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { pontosDeColeta } from "@/lib/ops/serie-coleta.js";
import { Sparkline } from "@/components/dashboard/sparkline";

describe("série de coleta (sem número inventado)", () => {
  it("descarta dia sem coleta e calcula o percentual real", () => {
    expect(
      pontosDeColeta([
        { dia: "2026-12-01", ok: 0, total: 0 },
        { dia: "2026-12-02", ok: 1, total: 4 },
        { dia: "2026-12-03", ok: 3, total: 4 },
      ]),
    ).toEqual([
      { dia: "2026-12-02", ok: 1, total: 4, pct: 25 },
      { dia: "2026-12-03", ok: 3, total: 4, pct: 75 },
    ]);
  });

  it("um único dia não vira linha", () => {
    const html = renderToStaticMarkup(
      createElement(Sparkline, {
        pontos: [{ dia: "2026-12-03", ok: 1, total: 1, pct: 100 }],
      }),
    );
    expect(html).toContain("Sem série histórica");
    expect(html).not.toContain("<polyline");
  });

  it("dois dias reais desenham a linha", () => {
    const html = renderToStaticMarkup(
      createElement(Sparkline, {
        pontos: [
          { dia: "2026-12-02", ok: 1, total: 2, pct: 50 },
          { dia: "2026-12-03", ok: 2, total: 2, pct: 100 },
        ],
      }),
    );
    expect(html).toContain("sparkline-coleta");
    expect(html).toContain("2026-12-02");
    expect(html).toContain("100%");
  });
});
