import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { confirmarFalha, CONFIRMACAO_MS, type ComponentState } from "@/lib/health/probe.js";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { TrilhaIndisponivelError, comFalhaFechada } from "@/lib/audit/availability.js";

/**
 * T153 · Bloquear é imediato, alertar é confirmado (FR-042, FR-043, SR-006, ADR-0012).
 *
 * As duas metades puxam em direções opostas: "primeira ocorrência" pede pressa,
 * "não alarmar por transitório" pede paciência. Separá-las atende as duas — a
 * plataforma para na hora, o operador é acordado só quando é de verdade.
 *
 * O que este arquivo NÃO aceita: que o bloqueio espere a confirmação. Uma janela
 * de dois segundos em que uma operação crítica ainda tenha sucesso sem registro
 * possível é exatamente o que SR-006 proíbe.
 */
describe("falha transitória: bloqueio imediato, alerta confirmado", () => {
  let h: Harness;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  const esperaFalsa = () => Promise.resolve();

  it("o bloqueio NÃO espera confirmação: a primeira falha já recusa", async () => {
    await h.admin`alter table audit_log rename to audit_log_indisponivel`;
    const inicio = Date.now();
    try {
      await expect(
        comFalhaFechada(h.admin, () => Promise.resolve("nao-deveria")),
      ).rejects.toBeInstanceOf(TrilhaIndisponivelError);
      // Sem espera de confirmação no caminho do bloqueio.
      expect(Date.now() - inicio).toBeLessThan(CONFIRMACAO_MS);
    } finally {
      await h.admin`alter table audit_log_indisponivel rename to audit_log`;
    }
  });

  it("uma falha isolada NÃO gera alerta: a segunda sondagem desmente", async () => {
    let chamadas = 0;
    const sondar = (): Promise<ComponentState> => {
      chamadas += 1;
      return Promise.resolve("ok");
    };
    const r = await confirmarFalha(sondar, esperaFalsa);
    expect(r.confirmada).toBe(false);
    expect(chamadas).toBe(1);
  });

  it("a falha repetida CONFIRMA e libera o alerta", async () => {
    const r = await confirmarFalha(() => Promise.resolve("indisponivel"), esperaFalsa);
    expect(r.confirmada).toBe(true);
  });

  it("`desconhecido` não confirma — não saber não é estar fora", async () => {
    const r = await confirmarFalha(() => Promise.resolve("desconhecido"), esperaFalsa);
    // Alertar sobre o que não foi medido ensina a duvidar do alerta.
    expect(r.confirmada).toBe(false);
    expect(r.segundoEstado).toBe("desconhecido");
  });

  it("`degradado` também não confirma indisponibilidade", async () => {
    expect((await confirmarFalha(() => Promise.resolve("degradado"), esperaFalsa)).confirmada)
      .toBe(false);
  });

  it("a confirmação espera ~2 s, e não o ciclo de 30", () => {
    // Esperar duas falhas de 30 s levaria até um minuto — contraria FR-043.
    expect(CONFIRMACAO_MS).toBeLessThanOrEqual(2_000);
  });

  it("confirmada, o alerta nasce em escopo de sistema e com runbook", async () => {
    const a = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "trilha", severidade: "critico", escopo: null,
        correlationId: "c-t153", auditPendente: true,
      }),
    );
    expect(a.novo).toBe(true);

    const [linha] = await h.admin<
      { org_id: string | null; runbook_ref: string; audit_pending: boolean }[]
    >`select org_id, runbook_ref, audit_pending from alert where id = ${a.id}`;
    // A indisponibilidade é da instalação: atribuí-la a um tenant diria a ele
    // que o problema é dele.
    expect(linha!.org_id).toBeNull();
    // Alerta sem runbook é aviso sem instrução.
    expect(linha!.runbook_ref).toMatch(/runbooks\//);
    expect(linha!.audit_pending).toBe(true);
  });

  it("componente que oscila gera UM alerta, não um por oscilação", async () => {
    const primeiro = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "cofre", severidade: "critico", escopo: null,
        correlationId: "c-osc-1", auditPendente: false,
      }),
    );
    const segundo = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "cofre", severidade: "critico", escopo: null,
        correlationId: "c-osc-2", auditPendente: false,
      }),
    );
    expect(primeiro.novo).toBe(true);
    expect(segundo.novo).toBe(false);
    expect(segundo.id).toBe(primeiro.id);

    const [contagem] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from alert where component = 'cofre'`;
    expect(contagem!.n).toBe("1");
  });

  it("resolvido o alerta, uma nova ocorrência é um alerta novo", async () => {
    await h.admin`
      update alert set state = 'resolvido', resolved_at = now() where component = 'cofre'`;
    const novo = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "cofre", severidade: "critico", escopo: null,
        correlationId: "c-osc-3", auditPendente: false,
      }),
    );
    // A situação anterior terminou; esta é outra.
    expect(novo.novo).toBe(true);
  });

  it("o `event_id` do alerta é UUID v7 e nasce na emissão", async () => {
    const a = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "worker", severidade: "atencao", escopo: null,
        correlationId: "c-v7", auditPendente: false,
      }),
    );
    expect(a.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  });
});
