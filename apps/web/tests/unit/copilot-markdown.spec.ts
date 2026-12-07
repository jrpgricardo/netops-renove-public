import { describe, it, expect } from "vitest";
import { isExternalHref } from "../../lib/copilot/markdown-links.js";

describe("markdown-links", () => {
  it("identifica href http(s) como externo", () => {
    expect(isExternalHref("https://example.com/doc")).toBe(true);
    expect(isExternalHref("http://example.com")).toBe(true);
    expect(isExternalHref("/copiloto")).toBe(false);
    expect(isExternalHref("mailto:a@b.com")).toBe(false);
    expect(isExternalHref(undefined)).toBe(false);
  });
});

describe("CopilotMarkdown (contrato de segurança de links)", () => {
  it("links relativos não recebem target _blank", () => {
    expect(isExternalHref("/copiloto")).toBe(false);
    expect(isExternalHref("#secao")).toBe(false);
  });

  it("links absolutos http(s) são tratados como externos", () => {
    expect(isExternalHref("https://docs.example.com/guia")).toBe(true);
  });
});
