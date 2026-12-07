import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NapalmConjuntoPainel } from "../../app/(org)/dispositivos/napalm-conjunto-painel.js";
import { NapalmFactsPainel } from "../../app/(org)/dispositivos/napalm-facts-painel.js";

describe("painel NAPALM", () => {
  it("distingue get_facts da descoberta por fabricante", () => {
    const html = renderToStaticMarkup(
      <NapalmFactsPainel
        deviceId="d1"
        platformId="ios-xe"
        podeValidar
        inicial={{
          outcome: "sucesso",
          hostname: "lab-01",
          vendor: "Cisco",
          model: "IOSv",
          osVersion: "15.2",
          serialNumber: "SN1",
          uptimeSeconds: 90,
          interfaceNames: ["Gi0/0"],
          sanitizedError: null,
          collectedAt: "2026-10-15T14:00:00.000Z",
        }}
      />,
    );
    expect(html).toContain("Coleta NAPALM get_facts");
    expect(html).toContain("Não substitui a descoberta por fabricante");
    expect(html).toContain("lab-01");
    expect(html).not.toContain("Descoberta inicial");
  });

  it("mostra o resultado de get_interfaces", () => {
    const html = renderToStaticMarkup(
      <NapalmFactsPainel
        deviceId="d1"
        platformId="ios-xe"
        podeValidar={false}
        interfacesIniciais={{
          outcome: "sucesso",
          source: "get_interfaces",
          collectedAt: "2026-10-15T15:00:00.000Z",
          sanitizedError: null,
          interfaces: [{
            name: "Gi0/0",
            isUp: true,
            isEnabled: true,
            description: "uplink",
            speed: 1000,
            mtu: 1500,
            macAddress: null,
          }],
        }}
      />,
    );
    expect(html).toContain("Interfaces NAPALM get_interfaces");
    expect(html).toContain("Fonte: get_interfaces");
    expect(html).toContain("Gi0/0");
    expect(html).toContain("uplink");
  });

  it("mostra rota, vizinho BGP e o estado do conjunto", () => {
    const ficha = renderToStaticMarkup(
      <NapalmFactsPainel
        deviceId="d1"
        platformId="ios-xe"
        podeValidar={false}
        rotaInicial={{
          outcome: "sucesso",
          source: "get_route_to",
          collectedAt: "2026-10-15T16:00:00.000Z",
          sanitizedError: null,
          destination: "10.0.0.0/24",
          nextHop: "10.0.0.2",
        }}
        vizinhoInicial={{
          outcome: "capacidade_nao_suportada",
          source: "get_bgp_neighbors",
          collectedAt: "2026-10-15T16:01:00.000Z",
          sanitizedError: "capacidade_nao_suportada",
          peer: null,
        }}
      />,
    );
    expect(ficha).toContain("get_route_to");
    expect(ficha).toContain("10.0.0.0/24");
    expect(ficha).toContain("get_bgp_neighbors");
    expect(ficha).toContain("capacidade_nao_suportada");
    const conjunto = renderToStaticMarkup(
      <NapalmConjuntoPainel
        podeValidar
        dispositivos={[
          { id: "a", name: "sw-a", site: "sp", tags: ["core"], platformId: "ios-xe" },
          { id: "b", name: "sw-b", site: "rj", tags: ["edge"], platformId: "ios-xe" },
        ]}
        iniciais={[
          {
            deviceId: "a", name: "sw-a", estado: "concluido", outcome: "sucesso",
            source: "get_facts", sanitizedError: null, collectedAt: "2026-10-15T16:02:00.000Z",
          },
          {
            deviceId: "b", name: "sw-b", estado: "falhou", outcome: "falha",
            source: "get_facts", sanitizedError: "autenticacao_recusada", collectedAt: null,
          },
        ]}
      />,
    );
    expect(conjunto).toContain("Concluído");
    expect(conjunto).toContain("Falhou");
    expect(conjunto).toContain("sw-b");
    expect(conjunto).toContain("autenticacao_recusada");
    expect(conjunto).toContain("Alvos selecionados: 2");
    expect(conjunto).toContain("Filtro por site");
  });

  it("plataforma sem NAPALM não oferece botões de coleta", () => {
    const html = renderToStaticMarkup(
      <NapalmFactsPainel deviceId="d1" platformId="nxos" podeValidar />,
    );
    expect(html).toContain("sem getters NAPALM neste produto");
    expect(html).not.toContain("Coletar fatos");
    expect(html).not.toContain("Coletar rotas");
  });

  it("junos expõe coleta NAPALM (driver oficial)", () => {
    const html = renderToStaticMarkup(
      <NapalmFactsPainel deviceId="d1" platformId="junos" podeValidar />,
    );
    expect(html).toContain("Driver junos");
    expect(html).toContain("Coletar fatos");
  });
});