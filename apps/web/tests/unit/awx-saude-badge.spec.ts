import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FONTE = join(
  import.meta.dirname,
  "../../components/automacao/awx-saude-badge.tsx",
);

describe("AwxSaudeBadge · B-048", () => {
  it("liga /saude e marca dado velho", () => {
    const fonte = readFileSync(FONTE, "utf8");
    expect(fonte).toContain('href="/saude"');
    expect(fonte).toContain("awx-saude-stale");
    expect(fonte).toContain("[DADO VELHO]");
    expect(fonte).toContain("STALE_MS");
  });
});
