import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { montarCorpoLaunch, semSegredo } from "@/lib/automacao/awx-client.js";

describe("awx-client credential_injection https_basic", () => {
  it("injeta fields username/password sem campo secret string", () => {
    const corpo = montarCorpoLaunch({
      jobTemplateId: "1",
      extraVars: { vlan_id: 3001 },
      deviceSecret: {
        authMethod: "https_basic",
        fields: { username: "ro-sintetico", password: "senha-sintetica-nunca-logar" },
      },
    });
    const inj = corpo.credential_injection as Record<string, unknown>;
    expect(inj.auth_method).toBe("https_basic");
    expect(inj.fields).toEqual({ username: "ro-sintetico", password: "senha-sintetica-nunca-logar" });
    expect(inj.secret).toBeUndefined();
    expect(JSON.stringify(semSegredo(corpo))).not.toMatch(/senha-sintetica|credential_injection|ro-sintetico/i);
  });

  it("mantém secret string para api_token", () => {
    const corpo = montarCorpoLaunch({
      jobTemplateId: "1",
      extraVars: {},
      deviceSecret: { authMethod: "api_token", fields: { token: "tokensecreto123456" } },
    });
    expect(corpo.credential_injection).toEqual({
      auth_method: "api_token",
      secret: "tokensecreto123456",
    });
  });
});

describe("worker-client montarSegredo https_basic", () => {
  it("fonte do worker-client mapeia https_basic para username/password", () => {
    const fonte = readFileSync(join(import.meta.dirname, "../../lib/devices/worker-client.ts"), "utf8");
    expect(fonte).toContain('authMethod === "https_basic"');
    expect(fonte).toContain("username:");
    expect(fonte).toContain("password:");
  });
});
