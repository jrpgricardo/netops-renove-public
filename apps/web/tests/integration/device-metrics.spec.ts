import type postgres from "postgres";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import {
  calcularMetricaSc002,
  metricasDeDispositivos,
  META_SC002,
  JANELA_SC002_DIAS,
} from "@/lib/observability/metrics.js";
import { avaliarMetricaSc002 } from "@/lib/devices/sc002-metric.js";

/**
 * T446/T456 · Métricas por dispositivo e SC-002 (research D10).
 */
describe("métricas de dispositivo e SC-002", () => {
  let h: Harness;
  let org: string;
  let env: string;
  let usuario: string;
  let dispositivo: string;

  const periodo = {
    de: new Date(Date.now() - 30 * 86_400_000),
    ate: new Date(),
  };

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DevMetrics', 'devmetrics') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('devm@t', 'h') returning id`;
    usuario = u!.id;
    const [d] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, vendor_id, platform_id, validation_state
      ) values (${org}, ${env}, 'sw-core', '10.1.1.1', 'cisco', 'ios-xe', 'validated')
      returning id`;
    dispositivo = d!.id;

    await h.admin`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method, verdict,
        duration_ms, job_jti, correlation_id, started_at, finished_at
      ) values
        (${org}, ${env}, ${dispositivo}, ${usuario}, 'ssh_password', 'success', 120,
         'jti-1', 'c-1', now() - interval '2 days', now() - interval '2 days'),
        (${org}, ${env}, ${dispositivo}, ${usuario}, 'ssh_password', 'auth_failure', 80,
         'jti-2', 'c-2', now() - interval '1 day', now() - interval '1 day'),
        (${org}, ${env}, ${dispositivo}, ${usuario}, 'ssh_password', 'timeout', 30000,
         'jti-3', 'c-3', now() - interval '12 hours', now() - interval '12 hours')`;
  }, 180_000);

  // RCA 2026-09-10: isolado, stop_total=2,3–4,2s (container.stop 2,1–4,0s;
  // pools <60ms). Sob coverage serial longo + RYUK off, container.stop passou
  // de 10s (default do hook) sem conexão pendente — margem local 60s, sem
  // hookTimeout global. Timing: NETOPS_HARNESS_STOP_TIMING=1.
  afterAll(async () => {
    const t0 = Date.now();
    await h?.stop();
    if (process.env.NETOPS_HARNESS_STOP_TIMING === "1") {
      process.stderr.write(`[device-metrics.afterAll] stop_total=${Date.now() - t0}ms\n`);
    }
  }, 60_000);

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  it("T446 · expõe estado, duração e falhas consecutivas por dispositivo", async () => {
    const linhas = await comEscopo((tx) => metricasDeDispositivos(tx, periodo));
    expect(linhas).toHaveLength(1);
    const m = linhas[0]!;
    expect(m.deviceId).toBe(dispositivo);
    expect(m.estado).toBe("validated");
    expect(m.tentativasNoPeriodo).toBe(3);
    expect(m.duracaoMs).toBe(30000);
    expect(m.falhasConsecutivas).toBe(2);
    expect(m.proporcaoSucesso).toBeCloseTo(33.33, 1);
  });

  it("T456 · SC-002 conta falhas classificadas sobre denominador de 30 dias", async () => {
    const m = await comEscopo((tx) => calcularMetricaSc002(tx, periodo));
    expect(m.denominador).toBe(2);
    expect(m.numerador).toBe(2);
    expect(m.percentual).toBe(100);
    expect(m.meta).toBe(META_SC002);
    expect(m.dentroDaMeta).toBe(true);
    expect(JANELA_SC002_DIAS).toBe(30);
  });

  it("T456 · veredito não acionável reduz SC-002 abaixo da meta", async () => {
    await h.admin`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method, verdict,
        duration_ms, job_jti, correlation_id, started_at, finished_at
      ) values (
        ${org}, ${env}, ${dispositivo}, ${usuario}, 'ssh_password', 'host_identity_pending',
        50, 'jti-4', 'c-4', now() - interval '1 hour', now() - interval '1 hour'
      )`;
    const m = await comEscopo((tx) => calcularMetricaSc002(tx, periodo));
    expect(m.denominador).toBe(3);
    expect(m.numerador).toBe(2);
    expect(m.percentual).toBeCloseTo(66.67, 1);
    expect(m.dentroDaMeta).toBe(false);
  });

  it("T456 · job emite alerta quando SC-002 está abaixo de 95%", async () => {
    await comEscopo((tx) => avaliarMetricaSc002(tx));
    const alertas = await h.admin<{ component: string; state: string }[]>`
      select component, state from alert where correlation_id like 'sc002-metric-%'`;
    expect(alertas.some((a) => a.component === "worker" && a.state === "aberto")).toBe(true);
  });
});
