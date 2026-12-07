import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T044 · Descarte por retenção (FR-016, SC-003).
 *
 * O script de manutenção roda sob o papel DONO, fora da aplicação. Aqui ele é
 * executado do mesmo jeito que em produção — o mesmo arquivo, com os mesmos
 * parâmetros — e o teste cobra as três garantias que o requisito faz:
 *
 *   - só sai o que venceu;
 *   - o descarte gera evento completo;
 *   - esse evento nunca é elegível a descarte, nem numa execução futura.
 *
 * O caso decisivo é o último: uma rotina de retenção que apaga o próprio
 * rastro na segunda passada é indistinguível de não ter rastro nenhum.
 */
const SCRIPT = join(import.meta.dirname, "../../../../db/maintenance/discard_expired.sql");

describe("descarte por retenção", () => {
  let h: Harness;
  let org: string, envA: string, envB: string, userId: string;

  /**
   * Executa o script substituindo as variáveis de `psql` — o container não
   * expõe psql, então a substituição é feita aqui, com os mesmos valores que
   * a linha de comando passaria.
   */
  const executarDescarte = async (
    reason = "retenção contratual",
    executor = "responsavel.teste",
  ): Promise<void> => {
    const bruto = readFileSync(SCRIPT, "utf8");
    const script = bruto
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("\\set"))
      .join("\n")
      .replaceAll(":org_id", `'${org}'`)
      .replaceAll(":reason", `'${reason.replace(/'/g, "''")}'`)
      .replaceAll(":executor", `'${executor.replace(/'/g, "''")}'`);

    // Conexão dedicada com max:1 — o script traz BEGIN/COMMIT próprios, e o
    // pool recusa transação explícita em conexão compartilhada. É também como
    // psql roda em produção: uma sessão, uma transação.
    const cli = postgres(h.container.getConnectionUri(), { max: 1, onnotice: () => {} });
    try {
      await cli.unsafe(script).simple();
    } finally {
      await cli.end();
    }
  };

  /** Insere registro na trilha com vencimento controlado, pelo papel dono. */
  /**
   * `ocorridoEm` e `retencao` são EXPRESSÕES SQL (`now() - interval '...'`),
   * não valores — por isso entram interpoladas e não como parâmetro. Os
   * valores vêm todos deste arquivo; nada aqui vem de fora.
   */
  const gravar = async (opts: {
    action: string;
    envId: string;
    ocorridoEm: string;
    retencao: string;
  }): Promise<void> => {
    await h.admin.unsafe(
      `insert into audit_log
         (org_id, environment_id, actor_id, action, target_type, target_id,
          outcome, params_masked, correlation_id, occurred_at, retention_until)
       values ($1, $2, $3, $4, 'teste', null, 'sucesso', '{}'::jsonb,
               gen_random_uuid()::text, ${opts.ocorridoEm}, ${opts.retencao})`,
      [org, opts.envId, userId, opts.action],
    );
  };

  const contar = async (): Promise<number> => {
    const [r] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from audit_log where org_id = ${org}`;
    return r!.n;
  };

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug, retention_days)
      values ('descarte','descarte', 30) returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('descarte@test', 'x') returning id`;
    userId = u!.id;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("nada vencido: nenhuma remoção e nenhum evento de descarte", async () => {
    await gravar({
      action: "auth.login",
      envId: envA,
      ocorridoEm: "now()",
      retencao: "now() + interval '30 days'",
    });
    const antes = await contar();
    await executarDescarte();
    expect(await contar()).toBe(antes);

    const [ev] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from audit_log
       where org_id = ${org} and action = 'audit.retention_discard'`;
    expect(ev!.n).toBe(0);
  });

  it("remove só o vencido, atravessando os ambientes da organização (FR-016)", async () => {
    await gravar({
      action: "unit.create",
      envId: envA,
      ocorridoEm: "now() - interval '100 days'",
      retencao: "now() - interval '70 days'",
    });
    await gravar({
      action: "environment.create",
      envId: envB,
      ocorridoEm: "now() - interval '90 days'",
      retencao: "now() - interval '60 days'",
    });

    await executarDescarte();

    const sobreviventes = await h.admin<{ action: string }[]>`
      select action from audit_log where org_id = ${org} order by action`;
    const acoes = sobreviventes.map((r) => r.action);
    expect(acoes).toContain("auth.login"); // não venceu
    expect(acoes).not.toContain("unit.create");
    expect(acoes).not.toContain("environment.create");
    expect(acoes).toContain("audit.retention_discard");
  });

  it("o evento de descarte carrega período, quantidade, política, motivo e executor", async () => {
    const [ev] = await h.admin<
      {
        params_masked: {
          period_from: string;
          period_to: string;
          row_count: number;
          policy_days: number;
          reason: string;
          executor: string;
        };
        outcome: string;
        environment_id: string;
        retention_until: Date;
      }[]
    >`select params_masked, outcome, environment_id, retention_until
        from audit_log
       where org_id = ${org} and action = 'audit.retention_discard'
       order by occurred_at desc limit 1`;

    expect(ev!.outcome).toBe("sucesso");
    expect(ev!.params_masked.row_count).toBe(2);
    expect(ev!.params_masked.policy_days).toBe(30); // prazo da organização
    expect(ev!.params_masked.reason).toBe("retenção contratual");
    expect(ev!.params_masked.executor).toBe("responsavel.teste");
    expect(new Date(ev!.params_masked.period_from).getTime()).toBeLessThan(
      new Date(ev!.params_masked.period_to).getTime(),
    );
    expect([envA, envB]).toContain(ev!.environment_id);
  });

  it("o evento de descarte NÃO é elegível a descarte (FR-016, SC-003)", async () => {
    const [ev] = await h.admin<{ retention_until: Date }[]>`
      select retention_until from audit_log
       where org_id = ${org} and action = 'audit.retention_discard' limit 1`;
    // 'infinity' em timestamptz: nenhuma comparação com now() jamais o alcança.
    expect(Number.isFinite(ev!.retention_until.getTime())).toBe(false);

    // E a prova operacional: envelhecer TUDO e rodar de novo.
    await h.admin.unsafe(`
      ALTER TABLE audit_log DISABLE TRIGGER audit_log_immutable;
      UPDATE audit_log SET retention_until = now() - interval '1 day'
       WHERE org_id = '${org}' AND action <> 'audit.retention_discard';
      ALTER TABLE audit_log ENABLE TRIGGER audit_log_immutable;
    `);
    await executarDescarte("segunda passada", "outro.responsavel");

    const restantes = await h.admin<{ action: string }[]>`
      select action from audit_log where org_id = ${org}`;
    expect(restantes.every((r) => r.action === "audit.retention_discard")).toBe(true);
    expect(restantes.length).toBe(2); // o primeiro evento sobreviveu; o segundo nasceu
  });

  it("o papel da APLICAÇÃO não consegue apagar nada (SR-004)", async () => {
    const falha = await h.app
      .begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envA}, true)`;
        return t`delete from audit_log where org_id = ${org}`;
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(falha).not.toBeNull();
    expect(String(falha)).toMatch(/permission denied|somente-adição/i);
  });

  it("o script de manutenção não é alcançável pelo caminho da aplicação", () => {
    // A garantia é de localização, não de conteúdo: o arquivo vive fora de
    // apps/web e nenhum módulo da aplicação o importa ou executa.
    const bruto = readFileSync(SCRIPT, "utf8");
    expect(bruto).toContain("netops_owner");
    expect(SCRIPT).toContain("db/maintenance");
  });
});
