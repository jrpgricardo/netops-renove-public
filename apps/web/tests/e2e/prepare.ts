import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness } from "../support/containers.js";
import { startVault } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import {
  caminhoMigrations,
  fingerprintMigrations,
} from "./helpers/e2e-env-guard.js";

/**
 * Prepara o mundo da jornada: PostgreSQL e OpenBao reais, um administrador com
 * segredo conhecido, e as variáveis que o servidor Next vai ler.
 *
 * A semente reproduz o que FR-001 define como ato ADMINISTRATIVO: organização,
 * ambiente e primeiro administrador provisionados sob o papel `owner`, fora da
 * interface — é o mesmo estado que
 * `db/maintenance/administer_organization.sql` produz em uma instalação real.
 * Tudo o mais é criado PELA jornada, pelas telas, que é o ponto do teste.
 */
export const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/**
 * Roda como PROCESSO SEPARADO, antes do Playwright subir o servidor Next: o
 * `webServer` é iniciado antes do `globalSetup`, então variáveis definidas lá
 * chegariam tarde demais. Os contêineres sobrevivem a este processo e são
 * derrubados pelo teardown, que os identifica pelo estado em arquivo.
 */
async function preparar(): Promise<void> {
  const h = await startHarness();
  const v = await startVault();

  const appUrl = h.appUrl;

  const senha = "administrador-do-e2e-1";
  const [org] = await h.admin<{ id: string }[]>`
    insert into organization (name, slug) values ('Renove Piloto','renove-piloto') returning id`;
  const [env] = await h.admin<{ id: string }[]>`
    insert into environment (org_id, name, slug, kind)
    values (${org!.id}, 'Producao', 'producao', 'producao') returning id`;
  const [admin] = await h.admin<{ id: string }[]>`
    insert into app_user (login, password_hash)
    values ('admin@renove.test', ${await hashPassword(senha)}) returning id`;
  await h.admin`
    insert into user_membership (org_id, environment_id, user_id, role)
    values (${org!.id}, ${env!.id}, ${admin!.id}, 'admin_plataforma')`;

  // Aprovador distinto do solicitante (D-5-04) — gestor no mesmo par org+env.
  const senhaGestor = "gestor-do-e2e-automacao-1";
  const [gestor] = await h.admin<{ id: string }[]>`
    insert into app_user (login, password_hash)
    values ('gestor@renove.test', ${await hashPassword(senhaGestor)}) returning id`;
  await h.admin`
    insert into user_membership (org_id, environment_id, user_id, role)
    values (${org!.id}, ${env!.id}, ${gestor!.id}, 'gestor')`;

  const senhaLeitor = "leitor-do-e2e-copiloto-1";
  const [leitor] = await h.admin<{ id: string }[]>`
    insert into app_user (login, password_hash)
    values ('leitor@renove.test', ${await hashPassword(senhaLeitor)}) returning id`;
  await h.admin`
    insert into user_membership (org_id, environment_id, user_id, role)
    values (${org!.id}, ${env!.id}, ${leitor!.id}, 'leitor')`;

  await h.admin`
    insert into device (
      org_id, environment_id, name, management_address, management_port,
      vendor_id, platform_id, site, origin, inventory_state, validation_state,
      last_validated_at
    ) values (
      ${org!.id}, ${env!.id}, 'rtr-copiloto-01', '10.90.0.1', 22,
      'cisco', 'ios-xe', 'LAB', 'manual', 'pending_reconciliation', 'validated',
      now()
    )`;

  await h.admin`
    insert into device (
      org_id, environment_id, name, management_address, management_port,
      vendor_id, platform_id, site, origin, inventory_state, validation_state,
      last_validated_at
    ) values (
      ${org!.id}, ${env!.id}, 'rtr-copiloto-stale', '10.90.0.9', 22,
      'cisco', 'ios-xe', 'LAB', 'manual', 'pending_reconciliation', 'stale',
      now() - interval '8 days'
    )`;

  // Device RouterOS sintético (TEST-NET) — preview bridge-VLAN / banner SC-134 UI no E2E padrão (.82).
  await h.admin`
    insert into device (
      org_id, environment_id, name, management_address, management_port,
      vendor_id, platform_id, site, origin, inventory_state, validation_state,
      last_validated_at
    ) values (
      ${org!.id}, ${env!.id}, 'rtr-routeros-lab-01', '203.0.113.50', 443,
      'mikrotik', 'routeros', 'LAB', 'manual', 'pending_reconciliation', 'validated',
      now()
    )`;

  await h.admin`
    insert into alert (
      org_id, environment_id, component, severity, state, runbook_ref, correlation_id
    ) values (
      ${org!.id}, ${env!.id}, 'trilha', 'critico', 'aberto',
      'docs/runbooks/copiloto.md', ${`alert-e2e-copiloto-${Date.now()}`}
    )`;

  const webRoot = join(import.meta.dirname, "../..");
  writeFileSync(
    ARQUIVO_ESTADO,
    JSON.stringify(
      {
        databaseUrl: appUrl,
        ownerUrl: h.container.getConnectionUri(),
        baoAddr: v.addr,
        baoToken: v.appToken,
        orgId: org!.id,
        envId: env!.id,
        adminId: admin!.id,
        adminLogin: "admin@renove.test",
        adminSecret: senha,
        gestorLogin: "gestor@renove.test",
        gestorSecret: senhaGestor,
        leitorLogin: "leitor@renove.test",
        leitorSecret: senhaLeitor,
        containers: { postgres: h.container.getId(), vault: v.container.getId() },
        migrationsFingerprint: fingerprintMigrations(caminhoMigrations(webRoot)),
      },
      null,
      2,
    ),
  );

  // As conexões do harness precisam fechar: sem isso o processo fica vivo
  // segurando o pool, e o Playwright espera para sempre por um script que já
  // terminou o trabalho. Os CONTÊINERES seguem de pé — quem os derruba é o
  // teardown, pelos identificadores gravados acima.
  await h.app.end();
  await h.admin.end();
  // O harness abriu TRÊS conexões desde B-016. Esquecer a do dono deixaria o
  // processo vivo segurando o pool, e o Playwright esperaria por um script que
  // já terminou.
  await h.owner.end();
}

await preparar();
