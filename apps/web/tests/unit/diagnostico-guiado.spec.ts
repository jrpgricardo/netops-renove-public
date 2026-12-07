import { describe, it, expect } from "vitest";
import type postgres from "postgres";
import { diagnosticarDispositivoLocal } from "@/lib/devices/diagnostico-guiado.js";

const deviceId = "00000000-0000-0000-0000-000000000099";

function txRespostas(respostas: {
  vinculo?: { device_id: string }[];
  coletas?: { fonte: string; outcome: string; collected_at: Date }[];
  ifaces?: { interfaces: unknown; collected_at: Date; outcome: string }[];
}): postgres.TransactionSql {
  return ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("device_oxidized_node")) {
      return Promise.resolve(respostas.vinculo ?? []);
    }
    if (q.includes("union all") && q.includes("device_napalm_facts")) {
      return Promise.resolve(respostas.coletas ?? []);
    }
    if (q.includes("device_napalm_interfaces") && q.includes("order by collected_at desc")) {
      return Promise.resolve(respostas.ifaces ?? []);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
}

describe("diagnosticarDispositivoLocal", () => {
  it("reporta vínculo Oxidized ausente", async () => {
    const achados = await diagnosticarDispositivoLocal(txRespostas({}), deviceId);
    expect(achados).toContainEqual(
      expect.objectContaining({ codigo: "oxidized_vinculo_ausente", severidade: "info" }),
    );
  });

  it("sem coleta NAPALM → aviso", async () => {
    const achados = await diagnosticarDispositivoLocal(
      txRespostas({ vinculo: [{ device_id: deviceId }], coletas: [] }),
      deviceId,
    );
    expect(achados).toContainEqual(
      expect.objectContaining({ codigo: "napalm_sem_coleta", severidade: "aviso" }),
    );
  });

  it("última falha por fonte e interface down", async () => {
    const quando = new Date("2026-06-01T12:00:00Z");
    const achados = await diagnosticarDispositivoLocal(
      txRespostas({
        vinculo: [{ device_id: deviceId }],
        coletas: [
          { fonte: "get_facts", outcome: "falha", collected_at: quando },
          { fonte: "get_interfaces", outcome: "sucesso", collected_at: quando },
        ],
        ifaces: [{
          outcome: "sucesso",
          collected_at: quando,
          interfaces: [
            { name: "Gi0/1", is_up: true },
            { name: "Gi0/2", is_up: false },
          ],
        }],
      }),
      deviceId,
    );
    expect(achados).toContainEqual(
      expect.objectContaining({
        codigo: "napalm_ultima_falha",
        severidade: "alta",
        fonte: "get_facts",
      }),
    );
    const ifaceDown = achados.find((a) => a.codigo === "interface_down");
    expect(ifaceDown?.severidade).toBe("alta");
    expect(ifaceDown?.resumo).toContain("1 interface");
  });

  it("capacidade_nao_suportada gera aviso, não alta", async () => {
    const achados = await diagnosticarDispositivoLocal(
      txRespostas({
        vinculo: [{ device_id: deviceId }],
        coletas: [
          {
            fonte: "get_route_to",
            outcome: "capacidade_nao_suportada",
            collected_at: new Date(),
          },
        ],
      }),
      deviceId,
    );
    expect(achados).toContainEqual(
      expect.objectContaining({
        codigo: "napalm_ultima_falha",
        severidade: "aviso",
      }),
    );
  });
});