import { describe, expect, it } from "vitest";
import { classificarDiff, classificarLinha } from "@/lib/devices/oxidized-classificacao.js";

describe("classificação do diff mascarado", () => {
  it("categoriza roteamento e marca rota default como sensível", () => {
    const linha = classificarLinha("ip route 0.0.0.0 0.0.0.0 10.0.0.1");
    expect(linha.categoria).toBe("roteamento");
    expect(linha.sensivel).toBe(true);
    expect(linha.motivoSensivel).toBe("rota_default");
  });

  it("marca NTP e BGP para revisão humana", () => {
    expect(classificarLinha("ntp server 10.0.0.1").motivoSensivel).toBe("ntp");
    expect(classificarLinha("router bgp 65001").motivoSensivel).toBe("bgp");
  });

  it("resume categorias do diff sem inventar segredo", () => {
    const resumo = classificarDiff(
      ["ntp server 10.0.0.1", "interface GigabitEthernet0/1"],
      ["description antiga"],
    );
    expect(resumo.categorias).toEqual(expect.arrayContaining(["sistema", "interface"]));
    expect(resumo.temSensivel).toBe(true);
    expect(JSON.stringify(resumo)).not.toMatch(/password|secret|BEGIN/i);
  });

  it("linha sem padrão fica desconhecida e não sensível", () => {
    const linha = classificarLinha("foo bar baz");
    expect(linha.categoria).toBe("desconhecida");
    expect(linha.sensivel).toBe(false);
  });
});
