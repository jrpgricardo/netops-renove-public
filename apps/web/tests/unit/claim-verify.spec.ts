import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { generateKeyPairSync, sign, createPrivateKey } from "node:crypto";
import {
  verificarClaim,
  verificarClaimAwxCallback,
  lerChavesPublicas,
  type ChavesPublicas,
} from "@/lib/identity/claim-verify.js";

/**
 * T216 · Verificação da claim PELA APLICAÇÃO (FR-020, FR-033, US2/AC2).
 *
 * O escopo do evento ingerido vem da claim que a própria aplicação assinou —
 * **nunca do corpo**, que é escrito por quem se quer verificar.
 *
 * A ordem das checagens é o que estes casos fixam: forma, algoritmo, chave e
 * assinatura ANTES de qualquer leitura do conteúdo. Ler `exp` de um token não
 * verificado seria decidir com base no que o remetente escreveu.
 */
describe("verificação da claim interna", () => {
  const AUD = "netops-worker:teste";
  let privada: ReturnType<typeof createPrivateKey>;
  let chaves: ChavesPublicas;

  const b64url = (b: Buffer | string) => Buffer.from(b as never).toString("base64url");

  const montar = (
    corpo: Record<string, unknown>,
    cabecalho: Record<string, unknown> = { alg: "EdDSA", typ: "JWT", kid: "netops-claim:v1" },
    assinar = true,
  ): string => {
    const assinado = `${b64url(JSON.stringify(cabecalho))}.${b64url(JSON.stringify(corpo))}`;
    const assinatura = assinar
      ? sign(null, Buffer.from(assinado, "utf8"), privada)
      : Buffer.from("assinatura-falsa");
    return `${assinado}.${b64url(assinatura)}`;
  };

  const agora = Math.floor(Date.now() / 1000);
  const corpoBase = {
    iss: "netops-web",
    aud: AUD,
    sub: "worker-1",
    actions: ["audit.ingest"],
    correlation_id: "c-1",
    jti: "j-1",
    iat: agora,
    nbf: agora - 60,
    exp: agora + 30,
  };

  beforeAll(() => {
    const par = generateKeyPairSync("ed25519");
    privada = par.privateKey;
    const cru = par.publicKey.export({ format: "der", type: "spki" }).subarray(12);
    chaves = new Map([[1, cru.toString("base64")]]);
  });

  it("claim válida COM escopo devolve o par verificado", () => {
    // NO FIO o escopo é `org_id`/`environment_id`, como `probe-v2.yaml` declara
    // e como o validador Python sempre leu. Até 2026-08-30 este teste fixava
    // camelCase e passava — provando que o gêmeo em TypeScript concordava
    // consigo mesmo enquanto discordava do worker. Um token emitido pela
    // aplicação era recusado como `formato_invalido`, e ninguém viu porque o
    // caminho ainda não tinha chamador em produção.
    const r = verificarClaim(
      montar({ ...corpoBase, scope: { org_id: "org-1", environment_id: "env-1" } }),
      chaves, AUD, agora,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.claim.escopo).toEqual({ orgId: "org-1", environmentId: "env-1" });
      expect(r.claim.sujeito).toBe("worker-1");
    }
  });

  it("claim válida SEM escopo é sistema, nunca curinga", () => {
    const r = verificarClaim(montar(corpoBase), chaves, AUD, agora);
    expect(r.ok).toBe(true);
    // Ausência significa sistema. Tratá-la como "qualquer tenant" seria a
    // diferença entre um evento de instalação e um vazamento.
    if (r.ok) expect(r.claim.escopo).toBeNull();
  });

  it("escopo MALFORMADO é recusa, não ausência", () => {
    const r = verificarClaim(
      montar({ ...corpoBase, scope: { org_id: "org-1" } }),
      chaves, AUD, agora,
    );
    // Meio escopo virar "sem escopo" transformaria um erro numa permissão mais
    // ampla — exatamente a direção errada.
    expect(r).toEqual({ ok: false, motivo: "escopo_malformado" });
  });

  it("escopo em camelCase é MALFORMADO — o fio é snake_case", () => {
    const r = verificarClaim(
      montar({ ...corpoBase, scope: { orgId: "org-1", environmentId: "env-1" } }),
      chaves, AUD, agora,
    );
    // Aceitar as duas formas pareceria tolerância e seria o contrário: os dois
    // lados passariam a concordar sobre tokens diferentes, e a divergência
    // voltaria a ser invisível.
    expect(r).toEqual({ ok: false, motivo: "escopo_malformado" });
  });

  it("assinatura inválida é recusada", () => {
    expect(verificarClaim(montar(corpoBase, undefined, false), chaves, AUD, agora))
      .toEqual({ ok: false, motivo: "assinatura_invalida" });
  });

  it("corpo adulterado depois da assinatura é recusado", () => {
    const token = montar(corpoBase);
    const [cab, , sig] = token.split(".");
    const outro = b64url(JSON.stringify({ ...corpoBase, sub: "worker-impostor" }));
    expect(verificarClaim(`${cab}.${outro}.${sig}`, chaves, AUD, agora))
      .toEqual({ ok: false, motivo: "assinatura_invalida" });
  });

  it("algoritmo é IMPOSTO, nunca aceito do token", () => {
    const r = verificarClaim(
      montar(corpoBase, { alg: "none", typ: "JWT", kid: "netops-claim:v1" }),
      chaves, AUD, agora,
    );
    // Um token que escolhe o próprio algoritmo escolhe `none` no dia em que
    // alguém esquecer desta checagem.
    expect(r).toEqual({ ok: false, motivo: "algoritmo_nao_aceito" });
  });

  it("`kid` desconhecido é recusa, não tentativa com todas as chaves", () => {
    const r = verificarClaim(
      montar(corpoBase, { alg: "EdDSA", typ: "JWT", kid: "netops-claim:v99" }),
      chaves, AUD, agora,
    );
    // Tentar todas transformaria a rotação num oráculo.
    expect(r).toEqual({ ok: false, motivo: "chave_desconhecida" });
  });

  it("audiência de outra instalação é recusada", () => {
    expect(verificarClaim(montar(corpoBase), chaves, "netops-worker:outra", agora))
      .toEqual({ ok: false, motivo: "audiencia_incorreta" });
  });

  it("expirada além da tolerância é recusada; dentro dela ainda passa", () => {
    const token = montar(corpoBase);
    expect(verificarClaim(token, chaves, AUD, agora + 30 + 61))
      .toEqual({ ok: false, motivo: "expirada" });
    // ±60 s nos dois sentidos (ADR-0012): sem isso, relógio adiantado dentro da
    // margem recusaria claim recém-emitida.
    expect(verificarClaim(token, chaves, AUD, agora + 30 + 30).ok).toBe(true);
  });

  it("ainda não válida é distinguida de expirada", () => {
    const futura = { ...corpoBase, nbf: agora + 3600, exp: agora + 7200 };
    expect(verificarClaim(montar(futura), chaves, AUD, agora))
      .toEqual({ ok: false, motivo: "ainda_nao_valida" });
  });

  it("token malformado não derruba a verificação", () => {
    for (const lixo of ["", "a", "a.b", "a.b.c.d", "não.é.jwt"]) {
      expect(verificarClaim(lixo, chaves, AUD, agora).ok).toBe(false);
    }
  });

  it("lê as chaves públicas do diretório da instalação", () => {
    const c = lerChavesPublicas(
      "/claim-keys",
      () => ["netops-claim.v1.pub", "netops-claim.v2.pub", "README.md"],
      (caminho) => (caminho.includes("v1") ? "chave-um\n" : "chave-dois\n"),
    );
    expect([...c.keys()].sort()).toEqual([1, 2]);
    expect(c.get(1)).toBe("chave-um");
  });
});

describe("verificarClaimAwxCallback (T1043/T1075 · Opção A)", () => {
  const AUD_AWX = "netops-awx-callback:lab";
  const EXECUCAO = "exec-abc-123";
  let privada: ReturnType<typeof createPrivateKey>;
  let chaves: ChavesPublicas;

  const b64url = (b: Buffer | string) => Buffer.from(b as never).toString("base64url");

  const montar = (
    corpo: Record<string, unknown>,
    cabecalho: Record<string, unknown> = { alg: "EdDSA", typ: "JWT", kid: "netops-claim:v1" },
    assinar = true,
  ): string => {
    const assinado = `${b64url(JSON.stringify(cabecalho))}.${b64url(JSON.stringify(corpo))}`;
    const assinatura = assinar
      ? sign(null, Buffer.from(assinado, "utf8"), privada)
      : Buffer.from("assinatura-falsa");
    return `${assinado}.${b64url(assinatura)}`;
  };

  const agora = Math.floor(Date.now() / 1000);
  const corpoAwx = {
    iss: "netops-web",
    aud: AUD_AWX,
    sub: "awx-lab",
    actions: ["awx.callback"],
    scope: { org_id: "org-1", environment_id: "env-1" },
    correlation_id: "c-awx",
    jti: "j-awx",
    purpose: "awx_callback",
    execution_id: EXECUCAO,
    iat: agora,
    nbf: agora - 60,
    // TTL 35 min
    exp: agora + 2100,
  };

  beforeAll(() => {
    const par = generateKeyPairSync("ed25519");
    privada = par.privateKey;
    const cru = par.publicKey.export({ format: "der", type: "spki" }).subarray(12);
    chaves = new Map([[1, cru.toString("base64")]]);
  });

  afterEach(() => {
    delete process.env["CLAIM_AUDIENCE"];
  });

  it("claim AWX válida passa verificação completa", () => {
    const r = verificarClaimAwxCallback(montar(corpoAwx), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.claim.purpose).toBe("awx_callback");
      expect(r.claim.executionId).toBe(EXECUCAO);
      expect(r.claim.acoes).toContain("awx.callback");
    }
  });

  it("rejeita com audiencia_worker_proibida quando CLAIM_AUDIENCE == audiência AWX", () => {
    process.env["CLAIM_AUDIENCE"] = AUD_AWX;
    const r = verificarClaimAwxCallback(montar(corpoAwx), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r).toEqual({ ok: false, motivo: "audiencia_worker_proibida" });
  });

  it("rejeita com purpose_invalido quando purpose ≠ awx_callback", () => {
    const corpo = { ...corpoAwx, purpose: "worker" };
    const r = verificarClaimAwxCallback(montar(corpo), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r).toEqual({ ok: false, motivo: "purpose_invalido" });
  });

  it("rejeita com purpose_invalido quando purpose ausente", () => {
    const corpoSemPurpose = { ...corpoAwx };
    delete (corpoSemPurpose as { purpose?: string }).purpose;
    const r = verificarClaimAwxCallback(montar(corpoSemPurpose), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r).toEqual({ ok: false, motivo: "purpose_invalido" });
  });

  it("rejeita com execution_id_ausente quando campo faltando", () => {
    const corpoSemExec = { ...corpoAwx };
    delete (corpoSemExec as { execution_id?: string }).execution_id;
    const r = verificarClaimAwxCallback(montar(corpoSemExec), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r).toEqual({ ok: false, motivo: "execution_id_ausente" });
  });

  it("rejeita com execution_id_divergente quando não bate com o esperado", () => {
    const r = verificarClaimAwxCallback(montar(corpoAwx), chaves, AUD_AWX, "outro-exec-999", agora);
    expect(r).toEqual({ ok: false, motivo: "execution_id_divergente" });
  });

  it("claim do worker (purpose ausente) é recusada na rota AWX", () => {
    // Simula uma claim normal (TTL 30 s, sem purpose) tentando entrar na rota
    // de callback — deve cair em purpose_invalido
    const corpoWorker = {
      iss: "netops-web",
      aud: AUD_AWX,
      sub: "worker-1",
      actions: ["audit.ingest"],
      correlation_id: "c-1",
      jti: "j-1",
      iat: agora,
      nbf: agora - 60,
      exp: agora + 30,
    };
    const r = verificarClaimAwxCallback(montar(corpoWorker), chaves, AUD_AWX, EXECUCAO, agora);
    expect(r).toEqual({ ok: false, motivo: "purpose_invalido" });
  });

  it("claim expirada é recusada mesmo com purpose e execution_id corretos", () => {
    // 35 min + 61 s além da tolerância de relógio
    const r = verificarClaimAwxCallback(
      montar(corpoAwx), chaves, AUD_AWX, EXECUCAO, agora + 2100 + 61,
    );
    expect(r).toEqual({ ok: false, motivo: "expirada" });
  });

  it("dentro da janela de tolerância de relógio ainda é aceita", () => {
    // Logo após exp mas dentro da tolerância de ±60 s
    const r = verificarClaimAwxCallback(
      montar(corpoAwx), chaves, AUD_AWX, EXECUCAO, agora + 2100 + 30,
    );
    expect(r.ok).toBe(true);
  });
});
