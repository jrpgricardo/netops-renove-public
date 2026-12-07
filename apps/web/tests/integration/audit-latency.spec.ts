import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { withScope } from "../../lib/scope/context.js";
import { auditedOperation } from "../../lib/audit/writer.js";
import { uuidV7 } from "../../lib/observability/correlation.js";

/**
 * T067 · Linha de base de desempenho (FR-048, SC-020).
 *
 * A medição existe para responder a uma pergunta específica: **a garantia de
 * falha fechada de FR-047 cabe no orçamento de latência?** Gravar a trilha na
 * mesma transação da operação custa; se esse custo estourasse 500 ms no p95, a
 * saída seria abrir ADR avaliando otimização, particionamento ou fila durável
 * — e NUNCA remover a garantia para recuperar desempenho.
 *
 * Carga do piloto, conforme a assunção da spec e decisão de 2026-08-27:
 * 10 organizações com 2 ambientes cada, uso administrativo de equipe pequena,
 * 200 operações com concorrência 5.
 *
 * O que se mede é a operação administrativa COMPLETA — escrita de domínio mais
 * registro de auditoria na mesma transação — porque é isso que o operador
 * espera. Medir só o INSERT da trilha responderia uma pergunta que ninguém fez.
 *
 * A linha de base é gravada em arquivo: FR-048 pede "medição registrada como
 * linha de base desde a primeira entrega", e um número que só existe na saída
 * do CI não é linha de base — é anedota.
 */
const ORGS = 10;
const AMBIENTES_POR_ORG = 2;
const OPERACOES = 200;
const CONCORRENCIA = 5;
const LIMITE_P95_MS = 500;

const BASELINE = join(import.meta.dirname, "../../../../docs/performance-baseline.json");

function percentil(amostras: readonly number[], p: number): number {
  const ordenado = [...amostras].sort((a, b) => a - b);
  // Método do menor índice ≥ p: com 200 amostras o p95 é a 190ª, e nenhuma
  // interpolação esconde uma cauda ruim.
  const i = Math.ceil((p / 100) * ordenado.length) - 1;
  return ordenado[Math.max(0, Math.min(i, ordenado.length - 1))]!;
}

describe("linha de base de latência com auditoria transacional", () => {
  let h: Harness;
  const pares: { org: string; env: string; unidade: string }[] = [];
  let atorId: string;

  beforeAll(async () => {
    h = await startHarness();

    const hash = await hashPassword("senha-longa-de-teste");
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('perf@base.test', ${hash}) returning id`;
    atorId = u!.id;

    // Base povoada: 10 organizações × 2 ambientes. O volume importa porque um
    // índice que serve a uma organização pode não servir a dez.
    for (let o = 0; o < ORGS; o++) {
      const [org] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${`org-${o}`}, ${`org-${o}`}) returning id`;
      for (let e = 0; e < AMBIENTES_POR_ORG; e++) {
        const slug = `amb-${o}-${e}`;
        const [env] = await h.admin<{ id: string }[]>`
          insert into environment (org_id, name, slug) values (${org!.id}, ${slug}, ${slug})
          returning id`;
        await h.admin`
          insert into user_membership (org_id, environment_id, user_id, role)
          values (${org!.id}, ${env!.id}, ${atorId}, 'admin_plataforma')`;

        const [unidade] = await h.admin.begin(async (t) => {
          await t`select set_config('app.current_org', ${org!.id}, true)`;
          await t`select set_config('app.current_env', ${env!.id}, true)`;
          return t<{ id: string }[]>`
            insert into operational_unit (org_id, name) values (${org!.id}, ${`unidade-${o}-${e}`})
            returning id`;
        });

        // Credenciais e usuários já existentes, para que as consultas de
        // escopo não corram numa tabela vazia.
        await h.admin.begin(async (t) => {
          await t`select set_config('app.current_org', ${org!.id}, true)`;
          await t`select set_config('app.current_env', ${env!.id}, true)`;
          for (let c = 0; c < 3; c++) {
            await t`
              insert into credential (org_id, environment_id, alias, auth_method,
                                      owner_user_id, vault_path, vault_version)
              values (${org!.id}, ${env!.id}, ${`cred-${o}-${e}-${c}`}, 'ssh_password',
                      ${atorId}, ${`org/${org!.id}/env/${env!.id}/credential/cred-${c}`}, 1)`;
          }
        });

        pares.push({ org: org!.id, env: env!.id, unidade: unidade!.id });
      }
    }
  }, 300_000);

  afterAll(async () => {
    await h?.stop();
  });

  it(`p95 de ${OPERACOES} operações administrativas fica em até ${LIMITE_P95_MS} ms`, async () => {
    const amostras: number[] = [];
    let sequencia = 0;

    /** Uma operação administrativa completa, com auditoria na MESMA transação. */
    const operacao = async (i: number): Promise<number> => {
      const par = pares[i % pares.length]!;
      const nome = `unidade-medida-${sequencia++}`;
      const inicio = performance.now();

      await withScope(h.app, { orgId: par.org, environmentId: par.env }, (tx) =>
        auditedOperation(
          tx,
          { orgId: par.org, environmentId: par.env },
          {
            action: "unit.create",
            actorId: atorId,
            targetType: "operational_unit",
            targetId: null,
            correlationId: uuidV7(),
          },
          async (t) => {
            const [row] = await t<{ id: string }[]>`
              insert into operational_unit (org_id, name) values (${par.org}, ${nome})
              returning id`;
            return row!.id;
          },
        ),
      );

      return performance.now() - inicio;
    };

    // Concorrência 5: pool de trabalhadores consumindo a fila, que é como
    // uma equipe pequena usa a plataforma — não uma rajada sincronizada.
    let proxima = 0;
    const trabalhador = async () => {
      for (;;) {
        const i = proxima++;
        if (i >= OPERACOES) return;
        amostras.push(await operacao(i));
      }
    };
    await Promise.all(Array.from({ length: CONCORRENCIA }, () => trabalhador()));

    expect(amostras).toHaveLength(OPERACOES);

    const p50 = percentil(amostras, 50);
    const p95 = percentil(amostras, 95);
    const p99 = percentil(amostras, 99);
    const max = Math.max(...amostras);

    const linhaDeBase = {
      medido_em: new Date().toISOString(),
      requisito: "FR-048, SC-020",
      limite_p95_ms: LIMITE_P95_MS,
      carga: {
        organizacoes: ORGS,
        ambientes_por_organizacao: AMBIENTES_POR_ORG,
        operacoes: OPERACOES,
        concorrencia: CONCORRENCIA,
        descricao:
          "carga prevista para o piloto: até 10 organizações, uso administrativo de equipe pequena",
      },
      operacao_medida:
        "criação de unidade operacional com registro de auditoria na mesma transação (FR-047)",
      resultado_ms: {
        p50: Number(p50.toFixed(1)),
        p95: Number(p95.toFixed(1)),
        p99: Number(p99.toFixed(1)),
        max: Number(max.toFixed(1)),
      },
      nota:
        "Medido contra PostgreSQL em contêiner, na máquina de quem executou. Serve como linha de " +
        "base comparável entre execuções do mesmo ambiente, não como número de produção. " +
        "Exceder o limite abre ADR avaliando otimização, particionamento ou fila durável — e NÃO " +
        "autoriza remover a garantia de falha fechada de FR-047.",
    };

    mkdirSync(join(BASELINE, ".."), { recursive: true });
    writeFileSync(BASELINE, JSON.stringify(linhaDeBase, null, 2) + "\n");

    // eslint-disable-next-line no-console
    console.log(
      `[linha de base] p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms ` +
        `p99=${p99.toFixed(1)}ms max=${max.toFixed(1)}ms`,
    );

    expect(
      p95,
      `p95 de ${p95.toFixed(1)} ms excede ${LIMITE_P95_MS} ms — FR-048 manda abrir ADR avaliando ` +
        `otimização, particionamento ou fila durável, e proíbe remover a garantia de FR-047`,
    ).toBeLessThanOrEqual(LIMITE_P95_MS);
  }, 300_000);

  it("a auditoria transacional foi de fato exercida em todas as operações", async () => {
    // Sem esta conferência, um p95 excelente poderia significar apenas que a
    // escrita da trilha não aconteceu — o número mediria a coisa errada.
    const [n] = await h.admin<{ c: number }[]>`
      select count(*)::int as c from audit_log where action = 'unit.create'`;
    expect(n!.c).toBe(OPERACOES);
  });
});
