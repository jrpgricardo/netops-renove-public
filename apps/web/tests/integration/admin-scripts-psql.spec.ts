import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * Scripts administrativos executados pelo `psql` DE VERDADE (T119 + correção do
 * 1A.1).
 *
 * Este arquivo existe por causa de um defeito concreto. `db/maintenance/
 * administer_organization.sql` atravessou o 1A.1 inteiro sem funcionar: `psql`
 * não interpola `:'variavel'` dentro de `DO $$ ... $$`, e a primeira linha do
 * bloco falhava com "syntax error at or near :". Nada pegava, porque nenhum
 * teste chamava o caminho — e o teste que eu escrevera para o script de T119
 * substituía as variáveis por conta própria, provando o substituto.
 *
 * A lição virou regra deste arquivo: nada de substituto. O `psql` roda o
 * arquivo como o operador rodaria, com `-v`, contra o banco do harness.
 *
 * Se `psql` não estiver disponível, a suíte PULA com motivo declarado — nunca
 * passa em silêncio, porque um verde sem execução é o que este arquivo combate.
 */
const RAIZ = join(import.meta.dirname, "../../../..");

const temPsql = (() => {
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!temPsql)("scripts administrativos via psql real", () => {
  let h: Harness;
  let url: string;

  /**
   * Roda o script como o operador rodaria, e devolve stdout E stderr juntos:
   * `RAISE NOTICE` sai por stderr, e é justamente onde os scripts dizem o que
   * fizeram. Ler só stdout faria o teste concluir que nada aconteceu.
   */
  const psql = (script: string, vars: Record<string, string | number>): string => {
    const args = ["-v", "ON_ERROR_STOP=1"];
    for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
    args.push("-f", join(RAIZ, script));
    const r = spawnSync("psql", [url, ...args], { encoding: "utf8" });
    const saida = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    if (r.status !== 0) throw new Error(saida);
    return saida;
  };

  beforeAll(async () => {
    h = await startHarness();
    url = h.container.getConnectionUri();
  }, 180_000);
  afterAll(async () => h?.stop());

  describe("administer_organization", () => {
    const S = "db/maintenance/administer_organization.sql";
    const base = { slug: "", ambiente: "", admin_login: "", admin_hash: "", org_id: "", nome: "", retencao: 90, frescor: 24 };

    it("cria organização, ambiente e administrador em um ato", () => {
      const saida = psql(S, {
        ...base, acao: "criar", nome: "Renove", slug: "renove-t119",
        ambiente: "producao", admin_login: "admin@renove.test", admin_hash: "hash-argon2",
      });
      expect(saida).toMatch(/criada com ambiente .* e administrador/);
    });

    it("o provisionamento entra na trilha da organização criada", async () => {
      const [linha] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from audit_log
         where action = 'org.update' and params_masked->>'field' = 'provisionamento'`;
      expect(linha?.n).toBeGreaterThan(0);
    });

    it("altera políticas sem tocar no slug", async () => {
      // O slug compõe o caminho no cofre e é imutável: omiti-lo do UPDATE torna
      // a intenção explícita em vez de deixar a descoberta para o erro.
      const [org] = await h.admin<{ id: string; slug: string }[]>`
        select id, slug from organization where slug = 'renove-t119'`;
      const saida = psql(S, {
        ...base, acao: "alterar", org_id: org!.id, nome: "Renove S.A.", retencao: 365, frescor: 12,
      });
      expect(saida).toMatch(/atualizada/);

      const [depois] = await h.admin<{ slug: string; retention_days: number }[]>`
        select slug, retention_days from organization where id = ${org!.id}`;
      expect(depois?.retention_days).toBe(365);
      expect(depois?.slug, "o slug é imutável").toBe(org!.slug);
    });

    it("recusa ação desconhecida", () => {
      expect(() => psql(S, { ...base, acao: "apagar" })).toThrow(/acao deve ser/);
    });
  });

  describe("discard_expired_connector_checks (T338)", () => {
    const S = "db/maintenance/discard_expired_connector_checks.sql";

    it("remove o VENCIDO, preserva o vigente e deixa evento", async () => {
      const [org] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values ('Descarte', 'descarte-t338') returning id`;
      const [env] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org!.id}, 'prod', 'prod')
        returning id`;
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values ('t338@test', 'h') returning id`;
      const [cred] = await h.admin<{ id: string }[]>`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
        values (${org!.id}, ${env!.id}, 'c', 'api_token', 'p/c', ${u!.id}) returning id`;
      const [con] = await h.admin<{ id: string }[]>`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${org!.id}, ${env!.id}, 'nautobot', 'https://t338.cliente.test', ${cred!.id})
        returning id`;

      const inserir = (cid: string, dias: number, vencido: boolean) => h.admin`
        insert into connector_check
          (org_id, environment_id, connector_id, state, duration_ms, sanitized_error,
           correlation_id, checked_at, retention_until)
        values (${org!.id}, ${env!.id}, ${con!.id}, 'indisponivel', 10,
                'não foi possível alcançar o serviço', ${cid},
                now() - make_interval(days => ${dias}),
                ${vencido ? h.admin`now() - interval '1 day'` : h.admin`now() + interval '80 days'`})`;
      await inserir("t338-vencido", 200, true);
      await inserir("t338-vigente", 1, false);

      const saida = psql(S, {
        org_id: `'${org!.id}'`, executor: "'operador.t338'", reason: "'retenção de 90 dias'",
      });
      expect(saida).not.toMatch(/ERROR/);

      const restantes = await h.admin<{ correlation_id: string }[]>`
        select correlation_id from connector_check where org_id = ${org!.id}`;
      const ids = restantes.map((r) => r.correlation_id);
      expect(ids).not.toContain("t338-vencido");
      // Só sai o que passou do prazo. Um descarte que leva o vigente junto é
      // perda de dado, não retenção.
      expect(ids).toContain("t338-vigente");

      const [ev] = await h.admin<{ params_masked: Record<string, unknown>; eterno: boolean }[]>`
        select params_masked, retention_until = 'infinity' as eterno from audit_log
         where action = 'audit.retention_discard' and target_type = 'connector_check'
           and org_id = ${org!.id}`;
      expect(ev, "o descarte precisa deixar rastro").toBeDefined();
      expect(ev!.params_masked.row_count).toBe(1);
      // O evento de descarte NÃO é descartável: senão a segunda execução
      // apagaria o registro da primeira. A comparação é feita NO BANCO porque
      // `infinity` não sobrevive à conversão para `Date` do lado do JavaScript.
      expect(ev!.eterno).toBe(true);
    });

    it("nada vencido: não gera evento", () => {
      const [org] = [{ id: "00000000-0000-0000-0000-000000000000" }];
      const saida = psql(S, {
        org_id: `'${org.id}'`, executor: "'operador'", reason: "'nada a fazer'",
      });
      // Um "descartei zero" por execução transformaria a trilha em log de cron.
      expect(saida).toMatch(/nada vencido/);
    });
  });

  describe("service_identity", () => {
    const S = "db/admin/service_identity.sql";
    const base = { nome: "", subject_dn: "", fingerprint: "", acoes: "{}" };

    it("registra e lista", () => {
      psql(S, { ...base, acao: "registrar", nome: "w-psql", subject_dn: "CN=w,O=NetOps", fingerprint: "AA:BB", acoes: "{preflight.run}" });
      const saida = psql(S, { ...base, acao: "listar" });
      expect(saida).toContain("w-psql");
      expect(saida).toContain("ativa");
    });

    it("rotaciona e revoga", () => {
      psql(S, { ...base, acao: "rotacionar", nome: "w-psql", fingerprint: "CC:DD" });
      const saida = psql(S, { ...base, acao: "revogar", nome: "w-psql" });
      expect(saida).toMatch(/REVOGADA/);
    });

    it("recusa rotacionar identidade revogada", () => {
      expect(() => psql(S, { ...base, acao: "rotacionar", nome: "w-psql", fingerprint: "EE:FF" }))
        .toThrow(/identidade_revogada/);
    });
  });
});

/**
 * O trigger de 0014: a irreversibilidade da revogação passa a ser propriedade
 * do BANCO, e não do script. Vale inclusive para o papel dono — que é o único
 * que consegue escrever nesta tabela.
 */
describe("revogação de identidade é irreversível no banco (0014)", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256)
      values ('rev-1', 'CN=rev', 'AA:BB')`;
    await h.admin`
      update service_identity set status = 'revogada', revoked_at = now() where name = 'rev-1'`;
  }, 180_000);
  afterAll(async () => h?.stop());

  it("não volta a ativa, nem sob o papel dono", async () => {
    // Antes de 0014 isto passava: bastava limpar a data junto, e o CHECK de
    // coerência ficava satisfeito.
    await expect(
      h.admin`update service_identity set status = 'ativa', revoked_at = null where name = 'rev-1'`,
    ).rejects.toThrow(/revogacao_irreversivel/);
  });

  it("a data da revogação não pode ser reescrita", async () => {
    // O momento é o que a trilha registrou; reescrevê-lo faria a tabela
    // discordar da trilha, e quem investiga não saberia qual crer.
    await expect(
      h.admin`update service_identity set revoked_at = now() where name = 'rev-1'`,
    ).rejects.toThrow(/revogacao_irreversivel/);
  });

  it("não se rotaciona certificado de identidade revogada", async () => {
    // Seria ressuscitá-la por uma porta lateral: continuaria 'revogada', mas
    // apontando para um certificado em uso.
    await expect(
      h.admin`update service_identity set fingerprint_sha256 = 'ZZ:ZZ' where name = 'rev-1'`,
    ).rejects.toThrow(/revogacao_irreversivel/);
  });

  it("identidade ATIVA continua podendo ser alterada e revogada", async () => {
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256)
      values ('ativa-1', 'CN=ativa', 'CC:DD')`;
    await expect(
      h.admin`update service_identity set fingerprint_sha256 = 'EE:FF' where name = 'ativa-1'`,
    ).resolves.toBeDefined();
    await expect(
      h.admin`update service_identity set status = 'revogada', revoked_at = now() where name = 'ativa-1'`,
    ).resolves.toBeDefined();
  });
});
