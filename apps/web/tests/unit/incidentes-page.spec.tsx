import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("página de incidentes", () => {
  it("contrato de lista não inclui campos de segredo", async () => {
    const { default: Page } = await import("../../app/(org)/incidentes/page.js");
    const html = renderToStaticMarkup(<Page />);
    expect(html).toContain("Incidentes");
    expect(html).toContain("ITSM push desligado por padrão");
    expect(html).not.toMatch(/password|secret|BEGIN PRIVATE/i);
  });
});
