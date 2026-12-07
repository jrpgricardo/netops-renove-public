import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, breakAuditWrites, restoreAuditWrites, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { calcularDisponibilidade, JANELA_8X5, type Janela } from "@/lib/observability/availability.js";

/**
 * T203 · Declaração de janela de manutenção (B-014, ADR-0012, FR-047).
 *
 * Duas regras que o arquivo existe para fixar:
 *
 *   1. **Declaração prévia é do BANCO.** Excluída retroativamente, a manutenção
 *      vira desculpa — e uma métrica que se ajusta depois do fato não mede nada.
 *   2. **Sobreposição não desconta duas vezes.** Duas equipes declarando
 *      manutenções que se cruzam é situação real; recusar a segunda obrigaria
 *      alguém a editar a primeira, perdendo o registro de quem declarou o quê.
 */
describe("janela de manutenção", () => {
  let h: Harness;
  let org: string, env: string;
  let adminId: string, gestorId: string, engenheiroId: string;
  let rota: typeof import("../../app/api/maintenance-windows/route.js");

  const SP: Janela = { ...JANELA_8X5, fuso: "America/Sao_Paulo" };
  const emSP = (dia: number, hora: number, minuto = 0) =>
    new Date(Date.UTC(2026, 8, dia, hora + 3, minuto));

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
    });

  const declarar = (cookie: string, corpo: unknown) =>
    rota.POST(req("/api/maintenance-windows", { method: "POST", cookie, body: JSON.stringify(corpo) }));

  const futuro = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('manut', 'manut') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const mkUser = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      return u!.id;
    };
    adminId = await mkUser("admin@manut.test");
    gestorId = await mkUser("gestor@manut.test");
    engenheiroId = await mkUser("eng@manut.test");
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${env}, ${adminId}, 'admin_plataforma'),
        (${org}, ${env}, ${gestorId}, 'gestor'),
        (${org}, ${env}, ${engenheiroId}, 'engenheiro')`;

    rota = await import("../../app/api/maintenance-windows/route.js");
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  // ------------------------------------------------------ declaração prévia
  it("o BANCO recusa janela declarada depois de começar", async () => {
    await expect(
      h.admin`
        insert into maintenance_window
          (org_id, environment_id, starts_at, ends_at, declared_at, reason)
        values (${org}, ${env}, now() - interval '2 hours', now() - interval '1 hour',
                now(), 'retroativa')`,
    ).rejects.toThrow(/maintenance_declarada_antes/);
  });

  it("nem o papel DONO escapa da regra — ela vale para todos", async () => {
    // Se valesse só para a aplicação, bastaria um script administrativo para
    // apagar indisponibilidade da métrica.
    await expect(
      h.admin`
        insert into maintenance_window
          (org_id, environment_id, starts_at, ends_at, declared_at, reason)
        values (${org}, ${env}, now(), now() + interval '1 hour',
                now() + interval '30 minutes', 'declarada no futuro do início')`,
    ).rejects.toThrow(/maintenance_declarada_antes/);
  });

  it("intervalo invertido é recusado", async () => {
    await expect(
      h.admin`
        insert into maintenance_window
          (org_id, environment_id, starts_at, ends_at, declared_at, reason)
        values (${org}, ${env}, now() + interval '2 hours', now() + interval '1 hour',
                now(), 'invertida')`,
    ).rejects.toThrow(/maintenance_intervalo_valido/);
  });

  it("motivo vazio é recusado: janela sem motivo é exclusão sem justificativa", async () => {
    await expect(
      h.admin`
        insert into maintenance_window
          (org_id, environment_id, starts_at, ends_at, declared_at, reason)
        values (${org}, ${env}, now() + interval '1 hour', now() + interval '2 hours', now(), '   ')`,
    ).rejects.toThrow(/reason_check|check constraint/i);
  });

  // ------------------------------------------------------------ permissões
  it("engenheiro LÊ mas não declara", async () => {
    const cookie = await abrirSessao(engenheiroId);
    expect((await rota.GET(req("/api/maintenance-windows", { cookie }))).status).toBe(200);
    expect((await declarar(cookie, {
      startsAt: futuro(1), endsAt: futuro(2), reason: "tentativa",
    })).status).toBe(403);
  });

  it("gestor LÊ mas não declara", async () => {
    const cookie = await abrirSessao(gestorId);
    expect((await rota.GET(req("/api/maintenance-windows", { cookie }))).status).toBe(200);
    expect((await declarar(cookie, {
      startsAt: futuro(1), endsAt: futuro(2), reason: "tentativa",
    })).status).toBe(403);
  });

  it("nenhum papel de leitura EXCLUI", async () => {
    const [j] = await h.admin<{ id: string }[]>`
      insert into maintenance_window
        (org_id, environment_id, starts_at, ends_at, declared_at, reason)
      values (${org}, ${env}, now() + interval '10 hours', now() + interval '11 hours',
              now(), 'para excluir') returning id`;
    const r = await rota.DELETE(
      req(`/api/maintenance-windows?id=${j!.id}`, { method: "DELETE", cookie: await abrirSessao(gestorId) }),
    );
    expect(r.status).toBe(403);
  });

  it("administrador declara, e a resposta traz o que ficou registrado", async () => {
    const r = await declarar(await abrirSessao(adminId), {
      startsAt: futuro(1), endsAt: futuro(3), reason: "atualização do banco",
    });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ reason: "atualização do banco" });
  });

  it("a declaração é AUDITADA na mesma transação", async () => {
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'maintenance.declare'
         and params_masked->>'operation' = 'declare'
       order by occurred_at desc limit 1`;
    expect(linha!.params_masked.reason).toBe("atualização do banco");
    expect(linha!.params_masked.starts_at).toBeDefined();
  });

  it("com a trilha impedida, a janela NÃO é declarada", async () => {
    const antes = await h.admin<{ n: string }[]>`
      select count(*)::text as n from maintenance_window`;
    await breakAuditWrites(h.admin);
    try {
      const r = await declarar(await abrirSessao(adminId), {
        startsAt: futuro(5), endsAt: futuro(6), reason: "sem trilha",
      });
      expect(r.status).toBeGreaterThanOrEqual(500);
    } finally {
      await restoreAuditWrites(h.admin);
    }
    const depois = await h.admin<{ n: string }[]>`
      select count(*)::text as n from maintenance_window`;
    // Janela sem registro de quem a declarou é exatamente o que a auditoria
    // transacional existe para impedir.
    expect(depois[0]!.n).toBe(antes[0]!.n);
  });

  it("a exclusão também é auditada, com o intervalo que deixou de valer", async () => {
    const [j] = await h.admin<{ id: string }[]>`
      insert into maintenance_window
        (org_id, environment_id, starts_at, ends_at, declared_at, reason)
      values (${org}, ${env}, now() + interval '20 hours', now() + interval '21 hours',
              now(), 'a excluir') returning id`;
    const r = await rota.DELETE(
      req(`/api/maintenance-windows?id=${j!.id}`, { method: "DELETE", cookie: await abrirSessao(adminId) }),
    );
    expect(r.status).toBe(200);

    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'maintenance.declare' and params_masked->>'operation' = 'delete'`;
    // Excluir DEVOLVE o período ao cálculo: a operação aumenta a
    // indisponibilidade medida, e por isso precisa de registro tanto quanto a
    // declaração.
    expect(linha!.params_masked.window_id).toBe(j!.id);
    expect(linha!.params_masked.starts_at).toBeDefined();
  });

  // --------------------------------------------------------- sobreposição
  it("janelas SOBREPOSTAS são aceitas", async () => {
    const cookie = await abrirSessao(adminId);
    const a = await declarar(cookie, { startsAt: futuro(30), endsAt: futuro(34), reason: "equipe A" });
    const b = await declarar(cookie, { startsAt: futuro(32), endsAt: futuro(36), reason: "equipe B" });
    // Recusar a segunda obrigaria alguém a editar a primeira, perdendo o
    // registro de quem declarou o quê.
    expect([a.status, b.status]).toEqual([201, 201]);
  });

  it("sobreposição NÃO desconta o tempo duas vezes", () => {
    const periodo = { de: emSP(2, 8), ate: emSP(2, 18) };
    const declaradaEm = emSP(1, 9);
    const sobrepostas = [
      { de: emSP(2, 10), ate: emSP(2, 12), declaradaEm, responsavel: "equipe A" },
      { de: emSP(2, 11), ate: emSP(2, 13), declaradaEm, responsavel: "equipe B" },
    ];

    const d = calcularDisponibilidade(
      periodo, SP, [{ de: emSP(2, 10), ate: emSP(2, 13) }], sobrepostas,
    );

    // A união das duas janelas cobre 10h–13h: três horas, não quatro. O cálculo
    // varre minuto a minuto e pergunta se o instante está em ALGUMA janela — o
    // que torna a sobreposição inofensiva por construção.
    expect(d.segundosEmManutencao).toBe(3 * 3600);
    expect(d.segundosIndisponivel).toBe(0);
    expect(d.percentual).toBe(100);
  });

  it("a janela declarada aparece no relatório como causa da exclusão", () => {
    const periodo = { de: emSP(2, 8), ate: emSP(2, 18) };
    const d = calcularDisponibilidade(
      periodo, SP,
      [{ de: emSP(2, 14), ate: emSP(2, 15) }],
      [{ de: emSP(2, 14), ate: emSP(2, 15), declaradaEm: emSP(1, 9), responsavel: "equipe A" }],
    );
    // Sem este número, o relatório diria 100% e não diria por quê — e quem lê
    // não teria como distinguir "não caiu" de "caiu durante manutenção".
    expect(d.segundosEmManutencao).toBe(3600);
    expect(d.percentual).toBe(100);
  });
});
