import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiagnosticoPainel } from "../../app/(org)/dispositivos/diagnostico-painel.js";

describe("diagnóstico guiado local", () => {
  it("mostra achados sem dados sensíveis", () => {
    const html = renderToStaticMarkup(
      <DiagnosticoPainel
        deviceId="d1"
        iniciais={[
          {
            codigo: "napalm_ultima_falha",
            severidade: "alta",
            resumo: "Última coleta get_facts resultou em falha.",
            fonte: "get_facts",
            occurredAt: "2026-10-24T12:00:00.000Z",
          },
        ]}
      />,
    );
    expect(html).toContain("Diagnóstico guiado (local)");
    expect(html).toContain("get_facts");
    expect(html).not.toMatch(/password|secret|BEGIN/i);
  });
});
