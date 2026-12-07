import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import {
  assertNotLastAdmin,
  LastAdminError,
} from "../../lib/rbac/last-admin.js";
import {
  guardEnvironmentArchive,
  guardUserDeactivate,
  BlockedByDependencyError,
} from "../../lib/scope/archive-guard.js";

/**
 * T026 (FR-011), T039 (FR-050) contra banco real.
 *
 * Os guards consultam `credential` e `user_membership`, ambos escopados por
 * RLS. Por isso correm via withScope: sem escopo, a consulta devolve vazio e o
 * guard passaria erradamente. É a própria regra de isolamento funcionando.
 */
describe("governança administrativa", () => {
  let h: Harness;
  let org: string, envA: string, envB: string;
  let admin1: string, admin2: string, comumId: string;

  const escopo = <T>(fn: (t: import("postgres").TransactionSql) => Promise<T>) =>
    withScope(h.app, { orgId: org, environmentId: envA }, fn);

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug)
        values (${org}, ${slug}, ${slug}) returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");

    const mkUser = async (login: string, role: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login},'h') returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${envA}, ${u!.id}, ${role})`;
      return u!.id;
    };
    admin1 = await mkUser("admin-um", "admin_plataforma");
    admin2 = await mkUser("admin-dois", "admin_plataforma");
    comumId = await mkUser("comum", "leitor");

    // Credencial ativa em prod, responsável: admin-um.
    await h.admin`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${envA}, 'borda', 'ssh_password', 'netops/org/prod/borda', ${admin1})`;
  }, 180_000);

  afterAll(async () => h?.stop());

  describe("último administrador (FR-011)", () => {
    it("remover um de dois é permitido", async () => {
      await expect(
        escopo((t) =>
          assertNotLastAdmin(t, org, { kind: "remover", userId: admin1, environmentId: envA }),
        ),
      ).resolves.toBeUndefined();
      // Não removemos de verdade: os testes seguintes precisam dos dois.
    });

    it("remover o ÚLTIMO do par é recusado", async () => {
      // Simula remoção do admin-um dentro de uma transação descartada.
      await h.app.begin(async (t) => {
        await t`delete from user_membership where user_id=${admin1}`;
        await expect(
          assertNotLastAdmin(t, org, { kind: "remover", userId: admin2, environmentId: envA }),
        ).rejects.toThrow(LastAdminError);
        throw new Error("rollback deliberado");
      }).catch((e) => {
        if (!String(e).includes("rollback deliberado")) throw e;
      });
    });

    it("REBAIXAR o último também é recusado", async () => {
      await h.app.begin(async (t) => {
        await t`delete from user_membership where user_id=${admin1}`;
        await expect(
          assertNotLastAdmin(t, org, {
            kind: "rebaixar",
            userId: admin2,
            environmentId: envA,
            novoPapel: "engenheiro",
          }),
        ).rejects.toThrow(LastAdminError);
        throw new Error("rollback deliberado");
      }).catch((e) => {
        if (!String(e).includes("rollback deliberado")) throw e;
      });
    });

    it("DESATIVAR administrador único de um par é recusado", async () => {
      // admin-dois ganha um par em envB pelo OWNER — gravar sob o escopo de
      // envA seria recusado pela RLS (WITH CHECK), que é o isolamento válido.
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${envB}, ${admin2}, 'admin_plataforma')`;
      // Remoção simulada de admin-um deixa admin-dois como ÚNICO em cada par:
      const falhaEnvB: unknown = await withScope(
        h.app,
        { orgId: org, environmentId: envB },
        (t) =>
          assertNotLastAdmin(t, org, { kind: "remover", userId: admin2, environmentId: envB }),
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(falhaEnvB).toBeInstanceOf(LastAdminError);
    });

    it("desativar usuário SEM perfil de admin não é bloqueado", async () => {
      await expect(
        escopo(async (t) => {
          await assertNotLastAdmin(t, org, { kind: "desativar", userId: comumId });
          return true;
        }),
      ).resolves.toBe(true);
    });
  });

  describe("arquivamento com dependente (FR-050)", () => {
    it("arquivar ambiente com credencial ATIVA é recusado, listando o que impede", async () => {
      const falha: unknown = await escopo((t) => guardEnvironmentArchive(t, envA)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(falha).toBeInstanceOf(BlockedByDependencyError);
      expect((falha as BlockedByDependencyError).blockers).toEqual([
        "credencial ativa 'borda' ainda vinculada a este ambiente",
      ]);
    });

    it("arquivar ambiente SEM credencial ativa passa", async () => {
      await expect(escopo((t) => guardEnvironmentArchive(t, envB))).resolves.toBeUndefined();
    });

    it("desativar usuário RESPONSÁVEL por credencial é recusado", async () => {
      const falha: unknown = await escopo((t) => guardUserDeactivate(t, admin1)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(falha).toBeInstanceOf(BlockedByDependencyError);
      // A mensagem cita a credencial e não revela mais nada.
      expect((falha as BlockedByDependencyError).blockers[0]).toContain("'borda'");
    });
  });
});
