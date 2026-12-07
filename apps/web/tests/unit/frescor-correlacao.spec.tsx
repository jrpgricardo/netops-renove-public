import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FrescorPainel } from "../../app/(org)/dispositivos/frescor-painel.js";

describe("frescor e correlação", () => {
  it("painel de frescor não vaza segredo", () => {
    const html = renderToStaticMarkup(<FrescorPainel deviceId="d1" />);
    expect(html).not.toMatch(/password|secret|BEGIN/i);
  });
});
