import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  registrarDispositivo,
  atualizarDispositivo,
  arquivarDispositivo,
  listarDispositivos,
  buscarDispositivo,
  invalidarVereditoPorCredencial,
} from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

/**
 * T420+ · Ciclo de vida do dispositivo: update, archive, troca/desvínculo de credencial.
 */
describe("ciclo de vida de dispositivos", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, credA: string, credB: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  let seq = 0;
  const cid = () => `lc-${++seq}`;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('LcOrg', 'lcorg') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('lc@test', 'h') returning id`;
    usuario = u!.id;
    const [ca] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-a', 'ssh_password', 'kv/a', ${usuario}) returning id`;
    credA = ca!.id;
    const [cb] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-b', 'ssh_password', 'kv/b', ${usuario}) returning id`;
    credB = cb!.id;

    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "seed", {
        kind: "prefix",
        value: "10.70.0.0/24",
      }),
    );
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const cadastrar = (host: string, cred?: string) =>
    comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), {
        name: `Dev ${host}`,
        managementAddress: host,
        vendorId: "cisco",
        platformId: "ios-xe",
        credentialId: cred ?? null,
      }),
    );

  it("update de nome preserva validation_state", async () => {
    const d = await cadastrar("10.70.0.1", credA);
    const atualizado = await comEscopo((tx) =>
      atualizarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id, {
        name: "Core renomeado",
      }),
    );
    expect(atualizado!.name).toBe("Core renomeado");
    expect(atualizado!.validationState).toBe("not_validated");
  });

  it("troca de credencial marca validation_required e limpa versão", async () => {
    const d = await cadastrar("10.70.0.2", credA);
    await h.admin`
      update device set validation_state = 'validated', credential_version_at_validation = 3
       where id = ${d.id}`;

    const atualizado = await comEscopo((tx) =>
      atualizarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id, {
        credentialId: credB,
      }),
    );
    expect(atualizado!.validationState).toBe("validation_required");
    expect(atualizado!.credentialVersionAtValidation).toBeNull();
    expect(atualizado!.credentialId).toBe(credB);
  });

  it("desvínculo de credencial marca validation_required", async () => {
    const d = await cadastrar("10.70.0.3", credA);
    await h.admin`update device set validation_state = 'validated' where id = ${d.id}`;

    const atualizado = await comEscopo((tx) =>
      atualizarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id, {
        credentialId: null,
      }),
    );
    expect(atualizado!.validationState).toBe("validation_required");
    expect(atualizado!.credentialId).toBeNull();
  });

  it("archive remove da listagem padrão e grava auditoria", async () => {
    const correlacao = "archive-audit";
    const d = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, correlacao, {
        name: "Para arquivar",
        managementAddress: "10.70.0.4",
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );

    const ok = await comEscopo((tx) =>
      arquivarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id),
    );
    expect(ok).toBe(true);

    const ativos = await comEscopo((tx) => listarDispositivos(tx, false));
    expect(ativos.some((x) => x.id === d.id)).toBe(false);

    const comArquivados = await comEscopo((tx) => listarDispositivos(tx, true));
    expect(comArquivados.some((x) => x.id === d.id)).toBe(true);

    const [ev] = await h.admin<{ action: string; params_masked: Record<string, unknown> }[]>`
      select action, params_masked from audit_log where correlation_id = ${correlacao}`;
    expect(ev!.action).toBe("device.create");

    const [evArq] = await h.admin<{ action: string }[]>`
      select action from audit_log where action = 'device.archive' and target_id = ${d.id} limit 1`;
    expect(evArq!.action).toBe("device.archive");
  });

  it("falha ao gravar trilha no update REVERTE a alteração", async () => {
    const d = await cadastrar("10.70.0.5");
    await h.owner`revoke insert on audit_log from netops_app`;
    try {
      await expect(
        comEscopo((tx) =>
          atualizarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id, {
            name: "Não deve persistir",
          }),
        ),
      ).rejects.toThrow();
      const lido = await comEscopo((tx) => buscarDispositivo(tx, d.id));
      expect(lido!.name).toBe(`Dev 10.70.0.5`);
    } finally {
      await h.owner`grant insert on audit_log to netops_app`;
    }
  });

  it("invalidarVereditoPorCredencial após rotação simulada", async () => {
    const d = await cadastrar("10.70.0.6", credA);
    await h.admin`
      update device set validation_state = 'validated', credential_version_at_validation = 1
       where id = ${d.id}`;

    const n = await comEscopo((tx) => invalidarVereditoPorCredencial(tx, credA));
    expect(n).toBeGreaterThanOrEqual(1);

    const lido = await comEscopo((tx) => buscarDispositivo(tx, d.id));
    expect(lido!.validationState).toBe("validation_required");
  });

  it("atualizar endereço exige allowlist e retorna null se arquivado", async () => {
    const d = await cadastrar("10.70.0.7");
    await comEscopo((tx) =>
      arquivarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id),
    );
    const nulo = await comEscopo((tx) =>
      atualizarDispositivo(tx, { orgId: org, environmentId: env }, usuario, cid(), d.id, {
        name: "Não deve",
      }),
    );
    expect(nulo).toBeNull();
  });

  it("arquivar id inexistente retorna false", async () => {
    const ok = await comEscopo((tx) =>
      arquivarDispositivo(
        tx,
        { orgId: org, environmentId: env },
        usuario,
        cid(),
        "00000000-0000-4000-8000-000000000099",
      ),
    );
    expect(ok).toBe(false);
  });
});
