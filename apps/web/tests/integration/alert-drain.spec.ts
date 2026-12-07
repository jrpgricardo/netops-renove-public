import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { drenarAlertas } from "@/lib/alerting/drain.js";
import { uuidV7 } from "@/lib/audit/uuid7.js";

/**
 * T158 · Drenagem de alertas pendentes (FR-021, FR-043, ADR-0013).
 *
 * O que este arquivo protege é a **lacuna visível**. Uma trilha sem buraco
 * aparente, mas com buraco real, é pior que uma lacuna declarada: quem
 * investiga confia na continuidade e conclui que nada houve. Por isso o evento
 * drenado guarda o intervalo em que a trilha esteve fora, e `occurred_at`
 * recebe o momento da OCORRÊNCIA, não o da gravação.
 */
describe("drenagem dos alertas emitidos com a trilha fora", () => {
  let h: Harness;

  const emitir = (componente: "trilha" | "cofre" | "banco" | "worker", correlacao: string) =>
    h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente, severidade: "critico", escopo: null,
        correlationId: correlacao, auditPendente: true,
      }),
    );

  const drenar = () => h.admin.begin((tx) => drenarAlertas(tx, uuidV7));

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("sem pendentes, a drenagem não faz nada e não inventa evento", async () => {
    const r = await drenar();
    expect(r).toEqual({ drenados: 0, lacunaDe: null, lacunaAte: null });
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'alert.raised'`;
    expect(linha!.n).toBe("0");
  });

  it("o alerta emitido com a trilha fora nasce sem evento", async () => {
    const a = await emitir("trilha", "c-drain-1");
    const [linha] = await h.admin<{ audit_pending: boolean; audit_event_id: string | null }[]>`
      select audit_pending, audit_event_id from alert where id = ${a.id}`;
    // Gravar o evento na trilha que está fora seria circular.
    expect(linha!.audit_pending).toBe(true);
    expect(linha!.audit_event_id).toBeNull();
  });

  it("quando a trilha volta, o alerta chega a ela — uma vez", async () => {
    const r = await drenar();
    expect(r.drenados).toBe(1);

    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'alert.raised'`;
    expect(linha!.n).toBe("1");
  });

  it("a lacuna temporal fica EVIDENTE no evento", async () => {
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where action = 'alert.raised'`;
    const p = linha!.params_masked;
    expect(p.gap_from).toBeDefined();
    expect(p.gap_to).toBeDefined();
    expect(typeof p.gap_seconds).toBe("number");
    expect(p.component).toBe("trilha");
  });

  it("`occurred_at` é o da OCORRÊNCIA, não o da gravação", async () => {
    const [linha] = await h.admin<{ igual: boolean }[]>`
      select a.occurred_at = al.first_seen_at as igual
        from audit_log a join alert al on al.id = a.target_id::uuid
       where a.action = 'alert.raised'`;
    // Datar o evento pelo momento da gravação apagaria a lacuna que ele existe
    // para tornar visível.
    expect(linha!.igual).toBe(true);
  });

  it("drenar de novo NÃO duplica", async () => {
    const r = await drenar();
    expect(r.drenados).toBe(0);
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'alert.raised'`;
    expect(linha!.n).toBe("1");
  });

  it("a marca some e o `event_id` fica gravado no alerta", async () => {
    const [linha] = await h.admin<{ audit_pending: boolean; audit_event_id: string | null }[]>`
      select audit_pending, audit_event_id from alert where correlation_id = 'c-drain-1'`;
    expect(linha!.audit_pending).toBe(false);
    expect(linha!.audit_event_id).toMatch(/^[0-9a-f]{8}-/);
  });

  it("o `event_id` do alerta e o da trilha são o MESMO", async () => {
    const [linha] = await h.admin<{ iguais: boolean }[]>`
      select al.audit_event_id = a.event_id as iguais
        from alert al join audit_log a on a.target_id::uuid = al.id
       where al.correlation_id = 'c-drain-1'`;
    // É o que torna o reenvio inócuo: a chave de idempotência é uma só.
    expect(linha!.iguais).toBe(true);
  });

  it("vários pendentes drenam todos, em ordem de ocorrência", async () => {
    await emitir("cofre", "c-drain-2");
    await emitir("banco", "c-drain-3");
    const r = await drenar();
    expect(r.drenados).toBe(2);
    expect(r.lacunaDe).toBeInstanceOf(Date);

    const linhas = await h.admin<{ correlation_id: string }[]>`
      select correlation_id from audit_log
       where action = 'alert.raised' order by occurred_at`;
    expect(linhas.map((l) => l.correlation_id)).toEqual(["c-drain-1", "c-drain-2", "c-drain-3"]);
  });

  it("uma queda no meio da drenagem não deixa alerta sem evento nem evento sem marca", async () => {
    await emitir("worker", "c-drain-4");

    // Transação que grava e falha: `drenarAlertas` roda dentro dela.
    await expect(
      h.admin.begin(async (tx) => {
        await drenarAlertas(tx, uuidV7);
        throw new Error("queda simulada");
      }),
    ).rejects.toThrow(/queda simulada/);

    const [alerta] = await h.admin<{ audit_pending: boolean }[]>`
      select audit_pending from alert where correlation_id = 'c-drain-4'`;
    const [evento] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where action = 'alert.raised' and correlation_id = 'c-drain-4'`;
    // Ou os dois, ou nenhum: a marca continua de pé e o evento não existe.
    expect(alerta!.audit_pending).toBe(true);
    expect(evento!.n).toBe("0");

    // E a próxima drenagem o leva normalmente.
    expect((await drenar()).drenados).toBe(1);
  });
});
