import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinhaTempoPainel } from "../../app/(org)/dispositivos/linha-tempo-painel.js";

describe("linha do tempo do dispositivo", () => {
  it("mostra eventos locais com fonte e resultado", () => {
    const html = renderToStaticMarkup(
      <LinhaTempoPainel
        deviceId="d1"
        iniciais={[
          {
            occurredAt: "2026-10-24T12:00:00.000Z",
            kind: "napalm_coleta",
            source: "get_facts",
            outcome: "sucesso",
            summary: "Coleta NAPALM get_facts",
          },
          {
            occurredAt: "2026-10-24T11:00:00.000Z",
            kind: "oxidized_vinculo",
            source: "oxidized_node",
            outcome: null,
            summary: "Vínculo Oxidized criado",
          },
        ]}
      />,
    );
    expect(html).toContain("Linha do tempo");
    expect(html).toContain("get_facts");
    expect(html).toContain("sucesso");
    expect(html).toContain("Vínculo Oxidized criado");
    expect(html).toContain("Não consulta equipamento");
  });
});
