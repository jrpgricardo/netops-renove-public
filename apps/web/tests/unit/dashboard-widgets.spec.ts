import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { DonutChart } from "@/components/dashboard/donut";
import { SeverityBars } from "@/components/dashboard/severity-bars";
import { relativeTime } from "@/components/dashboard/badges";

describe("dashboard widgets (Fase 2)", () => {
  it("donut vazio mostra empty state sem fatias inventadas", () => {
    const html = renderToStaticMarkup(
      createElement(DonutChart, {
        fatias: [
          { chave: "a", rotulo: "A", valor: 0, cor: "#000" },
          { chave: "b", rotulo: "B", valor: 0, cor: "#111" },
        ],
        ariaLabel: "teste",
      }),
    );
    expect(html).toContain("Sem dados neste escopo");
  });

  it("legenda do donut mostra o rótulo inteiro, sem corte", () => {
    const html = renderToStaticMarkup(
      createElement(DonutChart, {
        fatias: [{ chave: "online", rotulo: "Com coleta OK", valor: 5, cor: "#059669" }],
        ariaLabel: "Saúde do ambiente",
      }),
    );
    expect(html).toContain("Com coleta OK");
    expect(html).toContain("5 · 100%");
    expect(html).not.toContain("truncate");
    expect(html).toContain('data-testid="donut-legenda"');
  });

  it("barras de severidade vazias não inventam altura", () => {
    const html = renderToStaticMarkup(
      createElement(SeverityBars, {
        fatias: [
          { chave: "critica", rotulo: "Crítica", valor: 0, cor: "#dc2626" },
          { chave: "alta", rotulo: "Alta", valor: 0, cor: "#ea580c" },
          { chave: "media", rotulo: "Média", valor: 0, cor: "#ca8a04" },
          { chave: "baixa", rotulo: "Baixa", valor: 0, cor: "#2563eb" },
        ],
        ariaLabel: "sev",
      }),
    );
    expect(html).toContain("Nenhum incidente aberto");
  });

  it("relativeTime trata ISO recente", () => {
    const iso = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(relativeTime(iso)).toMatch(/há 5 min/);
  });
});
