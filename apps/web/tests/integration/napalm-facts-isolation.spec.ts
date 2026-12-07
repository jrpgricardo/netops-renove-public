import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";
import { capacidadePorPlataforma } from "@/lib/devices/napalm-capacidade.js";
import { lerUltimasRotas, lerUltimosVizinhos } from "@/lib/devices/napalm-coleta.js";
import { lerUltimasInterfaces, lerUltimosFatos } from "@/lib/devices/napalm-facts.js";
import { lerSerieColeta } from "@/lib/ops/serie-coleta.js";
import { lerLinhaTempoDispositivo } from "@/lib/devices/linha-tempo.js";
import { buscarDispositivo } from "@/lib/devices/registry.js";

describe("isolamento dos fatos NAPALM", () => {
  let h: Harness;
  let orgA: string, envA: string, deviceA: string;
  let orgB: string, envB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const criar = async (nome: string, endereco: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${`nap@${nome}.test`}, 'h') returning id`;
      await comEscopo(o!.id, e!.id, (tx) =>
        registrarDestino(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `seed-${nome}`, {
          kind: "prefix",
          value: "10.22.0.0/24",
        }),
      );
      const d = await comEscopo(o!.id, e!.id, (tx) =>
        registrarDispositivo(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `c-${nome}`, {
          name: `sw-${nome}`,
          managementAddress: endereco,
          vendorId: "cisco",
          platformId: "ios-xe",
        }),
      );
      return { org: o!.id, env: e!.id, device: d.id };
    };
    ({ org: orgA, env: envA, device: deviceA } = await criar("orga-nap", "10.22.0.1"));
    ({ org: orgB, env: envB } = await criar("orgb-nap", "10.22.0.2"));
    await comEscopo(orgA, envA, (tx) => tx`
      insert into device_napalm_facts (
        org_id, environment_id, device_id, outcome, hostname, correlation_id
      ) values (
        ${orgA}, ${envA}, ${deviceA}, 'sucesso', 'somente-a', 'corr-a'
      )`);
    await comEscopo(orgA, envA, (tx) => tx`
      insert into device_napalm_interfaces (
        org_id, environment_id, device_id, outcome, source, interfaces, correlation_id
      ) values (
        ${orgA}, ${envA}, ${deviceA}, 'sucesso', 'get_interfaces',
        ${tx.json([{ name: "Gi0/0", is_up: true }])}, 'corr-if'
      )`);
    await comEscopo(orgA, envA, (tx) => tx`
      insert into device_napalm_routes (
        org_id, environment_id, device_id, outcome, source, routes, correlation_id
      ) values (
        ${orgA}, ${envA}, ${deviceA}, 'sucesso', 'get_route_to',
        ${tx.json([{ destination: "10.0.0.0/24" }])}, 'corr-rt'
      )`);
    await comEscopo(orgA, envA, (tx) => tx`
      insert into device_napalm_neighbors (
        org_id, environment_id, device_id, outcome, source, neighbors, correlation_id
      ) values (
        ${orgA}, ${envA}, ${deviceA}, 'sucesso', 'get_bgp_neighbors',
        ${tx.json([{ peer: "10.0.0.9" }])}, 'corr-nb'
      )`);
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("a série de coleta de B não conta o fato de A", async () => {
    const serieB = await comEscopo(orgB, envB, (tx) => lerSerieColeta(tx));
    expect(serieB).toEqual([]);
    const serieA = await comEscopo(orgA, envA, (tx) => lerSerieColeta(tx));
    expect(serieA).toHaveLength(1);
    expect(serieA[0]).toMatchObject({ ok: 1, total: 1, pct: 100 });
  });

  it("organização B não lê os fatos de A", async () => {
    const visto = await comEscopo(orgB, envB, (tx) => lerUltimosFatos(tx, deviceA));
    expect(visto).toBeNull();
    const linhas = await comEscopo(orgB, envB, (tx) =>
      tx<{ hostname: string }[]>`select hostname from device_napalm_facts`,
    );
    expect(linhas.map((l) => l.hostname)).not.toContain("somente-a");
  });

  it("organização B não lê as interfaces de A", async () => {
    const visto = await comEscopo(orgB, envB, (tx) => lerUltimasInterfaces(tx, deviceA));
    expect(visto).toBeNull();
    const linhas = await comEscopo(orgB, envB, (tx) =>
      tx<{ source: string }[]>`select source from device_napalm_interfaces`,
    );
    expect(linhas).toEqual([]);
  });

  it("organização B não lê rotas nem vizinhos de A", async () => {
    const rotas = await comEscopo(orgB, envB, (tx) => lerUltimasRotas(tx, deviceA));
    const vizinhos = await comEscopo(orgB, envB, (tx) => lerUltimosVizinhos(tx, deviceA));
    expect(rotas).toBeNull();
    expect(vizinhos).toBeNull();
  });

  it("organização B não resolve o dispositivo de A para capacidades", async () => {
    const visto = await comEscopo(orgB, envB, (tx) => buscarDispositivo(tx, deviceA));
    expect(visto).toBeNull();
    expect(capacidadePorPlataforma("ios-xe").suportada).toBe(true);
  });

  it("organização B não vê a linha do tempo de A", async () => {
    const eventos = await comEscopo(orgB, envB, (tx) => lerLinhaTempoDispositivo(tx, deviceA));
    expect(eventos).toEqual([]);
  });
});