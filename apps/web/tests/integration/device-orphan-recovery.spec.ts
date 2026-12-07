import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { recuperarValidacoesOrfas } from "@/lib/devices/orphan-recovery.js";

describe("recuperação de validações órfãs", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, dispositivo: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('OrfaoOrg', 'orfao') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    await h.admin`update environment set connector_timeout_ms = 1000 where id = ${env}`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('orfao@t', 'h') returning id`;
    usuario = u!.id;
    const [d] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, vendor_id, platform_id, validation_state
      ) values (${org}, ${env}, 'sw-orf', '10.9.9.9', 'cisco', 'ios-xe', 'validating')
      returning id`;
    dispositivo = d!.id;
    await h.admin`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method, verdict, job_jti, correlation_id,
        started_at
      ) values (
        ${org}, ${env}, ${dispositivo}, ${usuario}, 'ssh_password', 'success', 'jti-orf', 'c-orf',
        now() - interval '1 hour'
      )`;
    // finished_at null — tentativa aberta
    await h.admin`
      update validation_attempt set finished_at = null, verdict = 'success'
       where device_id = ${dispositivo}`;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("interrompe órfãos além de 2× timeout", async () => {
    const n = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return recuperarValidacoesOrfas(tx, new Date());
    });
    expect(n).toBeGreaterThanOrEqual(1);
    const [d] = await h.admin<{ validation_state: string }[]>`
      select validation_state from device where id = ${dispositivo}`;
    expect(d!.validation_state).toBe("not_validated");
  });
});
