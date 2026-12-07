import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { payloadHash } from "@/lib/audit/canonical.js";
import { anexarIdentidade } from "@/lib/identity/mtls-context.js";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { avaliarFolhas, alertarVencimentos } from "@/lib/identity/cert-watch.js";

/**
 * Convergência T213–T216, contra banco real.
 *
 * O fio comum dos quatro: módulo escrito, testado e sem chamador. Aqui cada um
 * é exercitado pelo caminho que roda em produção.
 */
describe("convergência do 1A.2", () => {
  let h: Harness;
  let org: string, env: string, adminId: string;
  let rotaIngest: { POST: (r: Request) => Promise<Response> };
  let rotaDisponibilidade: typeof import("../../app/api/availability/route.js");

  const DN = "CN=worker-1,O=NetOps";
  const IMPRESSAO = "f".repeat(64);
  const AUD = "netops-worker:convergencia";

  let assinarClaim: (corpo: Record<string, unknown>) => string;
  let dirChaves: string;

  const b64url = (b: Buffer | string) => Buffer.from(b as never).toString("base64url");

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (url: string, cookie?: string) =>
    new Request(`http://netops.test${url}`, {
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    });

  const evento = () => {
    const base = {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: new Date().toISOString(),
      correlation_id: `c-${Math.random()}`,
      params_masked: { reason: "impressao_divergente", subject_dn: "CN=x" },
    };
    return { ...base, event_id: crypto.randomUUID(), payload_schema_version: 1, payload_hash: payloadHash(base) };
  };

  const ingerir = (claim?: string) => {
    const e = evento();
    const r = new Request("https://web:3443/api/internal/audit-ingest", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(claim ? { "x-service-claim": claim } : {}),
      },
      body: JSON.stringify({ events: [e] }),
    });
    anexarIdentidade(r, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    return rotaIngest.POST(r).then((resp) => ({ resp, eventId: e.event_id }));
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    // Material da claim: só a chave PÚBLICA vai para o diretório que a
    // aplicação lê — a privada existe apenas neste processo de teste.
    const par = generateKeyPairSync("ed25519");
    const cru = par.publicKey.export({ format: "der", type: "spki" }).subarray(12);
    dirChaves = mkdtempSync(join(tmpdir(), "claim-keys-"));
    writeFileSync(join(dirChaves, "netops-claim.v1.pub"), `${cru.toString("base64")}\n`);
    process.env.CLAIM_KEYS_DIR = dirChaves;
    process.env.CLAIM_AUDIENCE = AUD;

    assinarClaim = (corpo) => {
      const cabecalho = { alg: "EdDSA", typ: "JWT", kid: "netops-claim:v1" };
      const assinado = `${b64url(JSON.stringify(cabecalho))}.${b64url(JSON.stringify(corpo))}`;
      return `${assinado}.${b64url(sign(null, Buffer.from(assinado, "utf8"), par.privateKey))}`;
    };

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('converge', 'converge') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('admin@converge.test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    adminId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${adminId}, 'admin_plataforma')`;
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('worker-1', ${DN}, ${IMPRESSAO}, array['audit.ingest'], 'ativa')`;

    rotaIngest = await import("../../app/api/internal/audit-ingest/route.js");
    rotaDisponibilidade = await import("../../app/api/availability/route.js");
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  const claimBase = () => {
    const agora = Math.floor(Date.now() / 1000);
    return {
      iss: "netops-web", aud: AUD, sub: "worker-1", actions: ["audit.ingest"],
      correlation_id: "c-claim", jti: `j-${Math.random()}`,
      iat: agora, nbf: agora - 60, exp: agora + 30,
    };
  };

  // ------------------------------------------------------------- T216
  it("T216 · claim COM escopo grava no par VERIFICADO", async () => {
    // `org_id`/`environment_id`: o formato do FIO, como `probe-v2.yaml` declara.
    // Até 2026-08-30 estes testes montavam camelCase e passavam — porque só o
    // verificador em TypeScript os lia. O validador Python recusava o mesmo
    // token como `formato_invalido`, e ninguém via: o escopo na claim nasceu em
    // T216 sem chamador em produção. A validação ponta a ponta do 1B pegou.
    const claim = assinarClaim({ ...claimBase(), scope: { org_id: org, environment_id: env } });
    const { resp, eventId } = await ingerir(claim);
    expect(resp.status).toBe(202);

    const [linha] = await h.admin<{ org_id: string | null; environment_id: string | null }[]>`
      select org_id, environment_id from audit_log where event_id = ${eventId}`;
    // US2/AC2, inalcançável até 2026-08-30: com identidade e escopo
    // verificados, o evento é registrado no escopo verificado.
    expect(linha!.org_id).toBe(org);
    expect(linha!.environment_id).toBe(env);
  });

  it("T216 · claim SEM escopo continua gerando evento de sistema", async () => {
    const { resp, eventId } = await ingerir(assinarClaim(claimBase()));
    expect(resp.status).toBe(202);
    const [linha] = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log where event_id = ${eventId}`;
    // Ausência significa sistema, nunca curinga.
    expect(linha!.org_id).toBeNull();
  });

  it("T216 · SEM claim nenhuma, o evento é de sistema", async () => {
    const { resp, eventId } = await ingerir();
    expect(resp.status).toBe(202);
    const [linha] = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log where event_id = ${eventId}`;
    expect(linha!.org_id).toBeNull();
  });

  it("T216 · claim com assinatura inválida PARA a requisição", async () => {
    const bom = assinarClaim(claimBase());
    const ruim = `${bom.slice(0, bom.lastIndexOf(".") + 1)}${"A".repeat(86)}`;
    const { resp } = await ingerir(ruim);
    // Aceitar mesmo assim trataria credencial inválida como ausência de
    // credencial — que é o oposto.
    expect(resp.status).toBe(401);
    expect(await resp.json()).toMatchObject({ error: "claim_invalida" });
  });

  it("T216 · a recusa da claim SOBREVIVE na trilha", async () => {
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'worker.identity_rejected'
         and params_masked->>'reason' = 'assinatura_invalida'`;
    expect(linha).toBeDefined();
  });

  it("T216 · claim de OUTRO sujeito é recusada, mesmo válida", async () => {
    const claim = assinarClaim({ ...claimBase(), sub: "worker-impostor" });
    const { resp } = await ingerir(claim);
    // O canal provaria uma identidade e o escopo diria outra.
    expect(resp.status).toBe(401);
  });

  it("T216 · `org_id` no CORPO continua sendo só alegação", async () => {
    const claim = assinarClaim(claimBase());
    const e = evento();
    const r = new Request("https://web:3443/api/internal/audit-ingest", {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-claim": claim },
      body: JSON.stringify({ events: [{ ...e, claimed_org_id: org, claimed_environment_id: env }] }),
    });
    anexarIdentidade(r, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    expect((await rotaIngest.POST(r)).status).toBe(202);

    const [linha] = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log where event_id = ${e.event_id}`;
    // A claim não trazia escopo: o corpo não promove o evento a tenant.
    expect(linha!.org_id).toBeNull();

    const [divergencia] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'audit.scope_mismatch'`;
    expect(Number(divergencia!.n)).toBeGreaterThan(0);
  });

  it("T218 · claim cujo escopo NÃO EXISTE é recusada com código próprio", async () => {
    const inexistente = "00000000-0000-4000-8000-00000000dead";
    const claim = assinarClaim({
      ...claimBase(),
      scope: { org_id: inexistente, environment_id: inexistente },
    });
    const { resp } = await ingerir(claim);

    // 422 e não 500: a integridade já era protegida pela chave estrangeira, mas
    // erro interno esconde a causa de quem precisa agir.
    expect(resp.status).toBe(422);
    expect(await resp.json()).toMatchObject({ error: "escopo_inexistente" });
  });

  it("T218 · a recusa por escopo inexistente SOBREVIVE na trilha", async () => {
    const [linha] = await h.admin<{ org_id: string | null }[]>`
      select org_id from audit_log
       where action = 'worker.identity_rejected'
         and params_masked->>'reason' = 'escopo_inexistente'`;
    expect(linha).toBeDefined();
    // Em escopo de sistema: o par alegado não existe, então não há a quem
    // atribuir o evento.
    expect(linha!.org_id).toBeNull();
  });

  it("T218 · ambiente de OUTRA organização também é recusado", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('vizinha', 'vizinha') returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod')
      returning id`;

    // Par cruzado: organização daqui, ambiente de lá. Cada metade existe; o PAR
    // não — e é o par que define o escopo.
    const claim = assinarClaim({
      ...claimBase(),
      scope: { org_id: org, environment_id: outroEnv!.id },
    });
    const { resp } = await ingerir(claim);
    expect(resp.status).toBe(422);
  });

  it("T218 · o par válido continua sendo aceito", async () => {
    const claim = assinarClaim({ ...claimBase(), scope: { org_id: org, environment_id: env } });
    const { resp } = await ingerir(claim);
    // A checagem não pode recusar o legítimo: seria trocar um 500 raro por uma
    // recusa constante.
    expect(resp.status).toBe(202);
  });

  // ------------------------------------------------------------- T215
  it("T215 · a disponibilidade é consultável sob `health.read`", async () => {
    const r = await rotaDisponibilidade.GET(
      req("/api/availability?dias=7", await abrirSessao(adminId)),
    );
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      audit_trail: { target_percent: number; availability_percent: number };
      control_plane: { target_percent: number };
      window: { timezone: string; label: string };
      label: string;
    };
    expect(corpo.audit_trail.target_percent).toBe(99.9);
    expect(corpo.control_plane.target_percent).toBe(99);
    // A janela viaja JUNTO: mudança futura não reinterpreta o já medido.
    expect(corpo.window.label).toBe("8x5");
    expect(corpo.window.timezone).toBe("America/Sao_Paulo");
    expect(corpo.label).toMatch(/trilha em/);
  });

  it("T215 · `24x7` é opt-in explícito e muda o denominador", async () => {
    const cookie = await abrirSessao(adminId);
    const oito = (await (await rotaDisponibilidade.GET(
      req("/api/availability?dias=7", cookie),
    )).json()) as { audit_trail: { error_budget_seconds_left: number } };
    const vinteQuatro = (await (await rotaDisponibilidade.GET(
      req("/api/availability?dias=7&janela=24x7", cookie),
    )).json()) as { audit_trail: { error_budget_seconds_left: number }; window: { label: string } };

    expect(vinteQuatro.window.label).toBe("24x7");
    // 99,9% sobre 168 h dá mais segundos de orçamento que sobre 50 h — e uma
    // exigência efetiva muito maior, porque as horas fora da janela passam a
    // contar (ADR-0012).
    expect(vinteQuatro.audit_trail.error_budget_seconds_left)
      .toBeGreaterThan(oito.audit_trail.error_budget_seconds_left);
  }, 120_000);

  it("T215 · período inválido é recusado com código próprio", async () => {
    const r = await rotaDisponibilidade.GET(
      req("/api/availability?dias=9999", await abrirSessao(adminId)),
    );
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ error: "periodo_invalido" });
  });

  // ------------------------------------------------------------- T213
  it("T213 · vencimento pendente vira alerta de sistema", async () => {
    const vigilancia = avaliarFolhas("/pki-inexistente", new Date(), () => {
      throw new Error("ENOENT");
    });
    const n = await h.admin.begin((tx) => alertarVencimentos(tx, vigilancia));
    expect(n).toBe(3);

    const alertas = await h.admin<{ org_id: string | null; severity: string }[]>`
      select org_id, severity from alert where correlation_id like 'pki-%'`;
    expect(alertas.length).toBeGreaterThan(0);
    // A PKI é da instalação: atribuir o vencimento a uma organização diria a
    // ela que o problema é dela.
    expect(alertas.every((a) => a.org_id === null)).toBe(true);
  });

  it("T213 · repetir a vigilância NÃO duplica o alerta", async () => {
    const vigilancia = avaliarFolhas("/pki-inexistente", new Date(), () => {
      throw new Error("ENOENT");
    });
    await h.admin.begin((tx) => alertarVencimentos(tx, vigilancia));
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from alert where correlation_id like 'pki-%'`;
    // `emitirAlerta` desduplica por componente enquanto o estado é `aberto`.
    expect(Number(linha!.n)).toBeLessThanOrEqual(2);
  });

  // ------------------------------------------------------------- T214
  it("T214 · a rotina de retentativa existe e reencontra o que venceu", async () => {
    const { rotinasPadrao } = await import("@/lib/scheduler/runner.js");
    const retry = (await rotinasPadrao()).find((r) => r.nome === "webhook_retry")!;

    const a = await h.admin.begin((tx) =>
      emitirAlerta(tx, {
        componente: "banco", severidade: "critico",
        escopo: { orgId: org, environmentId: env },
        correlationId: "c-retry", auditPendente: false,
      }),
    );
    const [ep] = await h.admin<{ id: string }[]>`
      insert into webhook_endpoint (org_id, environment_id, url, secret_ref)
      values (${org}, ${env}, 'https://destino.cliente.test/hook', 'converge-prod')
      returning id`;
    await h.admin`
      insert into webhook_delivery
        (org_id, environment_id, alert_id, endpoint_id, attempt, state, error_kind, next_attempt_at)
      values (${org}, ${env}, ${a.id}, ${ep!.id}, 1, 'falhou', 'rede', now() - interval '1 minute')`;

    // Sem `BAO_ADDR` a montagem do assinador falha — e a rotina precisa
    // sobreviver a isso sem derrubar o ciclo do agendador.
    delete process.env.BAO_ADDR;
    await expect(h.admin.begin((tx) => retry.executar(tx))).rejects.toThrow();

    const [pendente] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from webhook_delivery
       where state = 'falhou' and next_attempt_at <= now()`;
    // A entrega continua pendente: falhar em reentregar não perde o registro.
    expect(Number(pendente!.n)).toBeGreaterThan(0);
  });

  it("T214 · sem nada vencido, a rotina não toca no cofre", async () => {
    const { rotinasPadrao } = await import("@/lib/scheduler/runner.js");
    const retry = (await rotinasPadrao()).find((r) => r.nome === "webhook_retry")!;
    await h.admin`update webhook_delivery set next_attempt_at = now() + interval '1 hour'`;
    // Montar o assinador a cada ciclo pagaria conexão com o cofre por nada,
    // trinta vezes por minuto numa instalação ociosa.
    await expect(h.admin.begin((tx) => retry.executar(tx))).resolves.toBeUndefined();
  });
});
