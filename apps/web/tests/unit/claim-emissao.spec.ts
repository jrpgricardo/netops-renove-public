import { describe, it, expect, afterEach } from "vitest";
import {
  emitirClaim,
  emitirClaimAwxCallback,
  decodificarAssinatura,
  ClaimError,
  TTL_SEGUNDOS,
  TTL_AWX_CALLBACK_SEGUNDOS,
  PURPOSE_AWX_CALLBACK,
  ACAO_AWX_CALLBACK,
  TOLERANCIA_RELOGIO_SEGUNDOS,
  type AssinadorTransit,
  type ClaimPayload,
} from "@/lib/identity/claim.js";
import { VaultError } from "@/lib/vault/client.js";

/**
 * T121 · Forma e conteúdo da claim (FR-033, SR-008).
 *
 * Aqui se verifica o que a claim DIZ e o que ela NÃO diz. A assinatura de
 * verdade, contra o Transit real, é assunto do teste de integração — este
 * arquivo garante que nenhum campo de segredo entra e que a janela temporal é
 * a acordada.
 */
const IDENTIDADE = {
  ok: true as const,
  id: "id-1",
  name: "worker-1",
  authorizedActions: ["preflight.run", "audit.ingest"] as const,
};

const assinadorFalso = (versao = 1): AssinadorTransit => ({
  sign: () => Promise.resolve(`vault:v${versao}:${Buffer.alloc(64, 7).toString("base64")}`),
  latestVersion: () => Promise.resolve(versao),
});

const partes = (token: string) => {
  const [h, p, s] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(h!, "base64url").toString()) as Record<string, unknown>,
    payload: JSON.parse(Buffer.from(p!, "base64url").toString()) as ClaimPayload,
    assinatura: s!,
  };
};

const emitir = (extra: Partial<{ escopo: { orgId: string; environmentId: string } }> = {}, agora = 1_700_000_000_000) =>
  emitirClaim(assinadorFalso(), IDENTIDADE, { audiencia: "netops-worker:inst-a", correlationId: "c-1", ...extra }, agora);

describe("emissão da claim interna", () => {
  it("produz um JWT compacto de três partes", async () => {
    const token = await emitir();
    expect(token.split(".")).toHaveLength(3);
  });

  it("impõe EdDSA e leva a versão da chave no kid", async () => {
    const { header } = partes(await emitir());
    expect(header["alg"]).toBe("EdDSA");
    expect(header["typ"]).toBe("JWT");
    // O `kid` sai da versão do Transit: é o que permite ao worker escolher a
    // chave pública certa durante a rotação.
    expect(header["kid"]).toBe("netops-claim:v1");
  });

  it("a janela é de 30 s, com nbf recuado pela tolerância de relógio", async () => {
    const { payload } = partes(await emitir());
    // 30 s e não 60: o worker aplica ±60 s, e com exp de 60 s a janela efetiva
    // chegaria a 120 s — o dobro do teto pedido.
    expect(payload.exp - payload.iat).toBe(TTL_SEGUNDOS);
    expect(payload.iat - payload.nbf).toBe(TOLERANCIA_RELOGIO_SEGUNDOS);
    expect(payload.exp - payload.nbf).toBe(TTL_SEGUNDOS + TOLERANCIA_RELOGIO_SEGUNDOS);
  });

  it("a audiência é da instalação", async () => {
    const { payload } = partes(await emitir());
    // Claim de um laboratório não vale em produção, ainda que assinada por uma
    // chave legítima daquele ambiente.
    expect(payload.aud).toBe("netops-worker:inst-a");
  });

  it("leva a identidade VERIFICADA e as ações dela", async () => {
    const { payload } = partes(await emitir());
    expect(payload.sub).toBe("worker-1");
    expect(payload.actions).toEqual(["preflight.run", "audit.ingest"]);
  });

  it("scope AUSENTE quando não há escopo — nunca nulo, nunca curinga", async () => {
    const { payload } = partes(await emitir());
    // Ausente significa escopo de SISTEMA. Emitir `scope: null` obrigaria o
    // worker a distinguir nulo de ausente, e a diferença não deve existir.
    expect("scope" in payload).toBe(false);
  });

  it("scope presente quando verificável", async () => {
    const { payload } = partes(await emitir({ escopo: { orgId: "o-1", environmentId: "e-1" } }));
    // `org_id`/`environment_id`: o formato do CONTRATO (`probe-v2.yaml`), que é
    // o que o worker valida. O tipo interno segue camelCase; o fio, não.
    expect(payload.scope).toEqual({ org_id: "o-1", environment_id: "e-1" });
  });

  it("jti é único por emissão", async () => {
    const a = partes(await emitir()).payload.jti;
    const b = partes(await emitir()).payload.jti;
    expect(a).not.toBe(b);
  });

  it("NENHUM campo de segredo entra na claim (SR-008)", async () => {
    const token = await emitir({ escopo: { orgId: "o-1", environmentId: "e-1" } });
    const bruto = Buffer.from(token.split(".")[1]!, "base64url").toString().toLowerCase();
    for (const proibido of ["password", "senha", "secret", "token", "private", "key", "credential"]) {
      expect(bruto, `claim não pode conter ${proibido}`).not.toContain(proibido);
    }
  });

  it("reassina quando a chave roda entre a leitura da versão e a assinatura", async () => {
    // O Transit assina com a versão corrente, que pode já não ser a lida. Um
    // `kid` mentindo sobre a chave faria o worker verificar com a errada.
    let chamadas = 0;
    const rotativo: AssinadorTransit = {
      latestVersion: () => Promise.resolve(1),
      sign: () => {
        chamadas += 1;
        return Promise.resolve(`vault:v2:${Buffer.alloc(64, 9).toString("base64")}`);
      },
    };
    const { header } = partes(
      await emitirClaim(rotativo, IDENTIDADE, { audiencia: "a", correlationId: "c" }),
    );
    expect(header["kid"]).toBe("netops-claim:v2");
    expect(chamadas, "reassina uma vez, não em laço").toBe(2);
  });

  it("cofre indisponível NÃO emite claim — falha fechada", async () => {
    // Sem claim, nada atravessa a fronteira. O preflight devolve
    // `cofre_indisponivel`, um dos quatro desfechos de FR-035.
    const fora: AssinadorTransit = {
      latestVersion: () => Promise.resolve(1),
      sign: () => Promise.reject(new VaultError("fora", "indisponivel")),
    };
    await expect(emitirClaim(fora, IDENTIDADE, { audiencia: "a", correlationId: "c" }))
      .rejects.toMatchObject({ kind: "cofre_indisponivel" });
  });

  it("assinatura em formato inesperado é erro de configuração, não indisponibilidade", async () => {
    // A distinção importa: uma manda olhar o serviço, a outra manda olhar a
    // configuração da chave.
    const torto: AssinadorTransit = {
      latestVersion: () => Promise.resolve(1),
      sign: () => Promise.resolve("assinatura-crua-sem-prefixo"),
    };
    await expect(emitirClaim(torto, IDENTIDADE, { audiencia: "a", correlationId: "c" }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
  });

  it("decodificarAssinatura extrai versão e bytes do formato do Transit", () => {
    const { versao, bytes } = decodificarAssinatura(`vault:v7:${Buffer.alloc(64, 1).toString("base64")}`);
    expect(versao).toBe(7);
    expect(bytes).toHaveLength(64);
    expect(() => decodificarAssinatura("v1:abc")).toThrow(ClaimError);
  });
});

describe("emissão da claim de callback AWX (T1043/T1075 · Opção A)", () => {
  // Limpa variável de ambiente entre testes para evitar interferência
  afterEach(() => {
    delete process.env["CLAIM_AUDIENCE"];
  });

  const AGORA = 1_700_000_000_000;
  const ESCOPO = { orgId: "org-1", environmentId: "env-1" };
  const EXECUCAO = "exec-abc-123";
  const AUD_AWX = "netops-awx-callback:lab";

  const emitirAwx = (
    overrides: Partial<{
      audiencia: string;
      executionId: string;
      escopo: { orgId: string; environmentId: string };
      jti: string;
    }> = {},
    assinador = assinadorFalso(),
  ) =>
    emitirClaimAwxCallback(
      assinador,
      IDENTIDADE,
      {
        audiencia: AUD_AWX,
        correlationId: "c-awx",
        escopo: ESCOPO,
        executionId: EXECUCAO,
        ...overrides,
      },
      AGORA,
    );

  it("TTL é 35 minutos (2100 s), não os 30 s do caminho worker", async () => {
    const { payload } = partes(await emitirAwx());
    expect(payload.exp - payload.iat).toBe(TTL_AWX_CALLBACK_SEGUNDOS);
    expect(TTL_AWX_CALLBACK_SEGUNDOS).toBe(2100);
    // Garante que não é o TTL do worker acidentalmente
    expect(payload.exp - payload.iat).not.toBe(TTL_SEGUNDOS);
  });

  it("purpose é awx_callback — nunca reutilizável em outras rotas", async () => {
    const { payload } = partes(await emitirAwx());
    expect((payload as Record<string, unknown>)["purpose"]).toBe(PURPOSE_AWX_CALLBACK);
    expect(PURPOSE_AWX_CALLBACK).toBe("awx_callback");
  });

  it("action forçada é awx.callback", async () => {
    const { payload } = partes(await emitirAwx());
    expect(payload.actions).toEqual([ACAO_AWX_CALLBACK]);
    expect(ACAO_AWX_CALLBACK).toBe("awx.callback");
  });

  it("audiência é a do AWX callback, não a do worker", async () => {
    const { payload } = partes(await emitirAwx());
    expect(payload.aud).toBe(AUD_AWX);
  });

  it("execution_id está no payload e corresponde ao contexto", async () => {
    const { payload } = partes(await emitirAwx());
    expect((payload as Record<string, unknown>)["execution_id"]).toBe(EXECUCAO);
  });

  it("scope presente com snake_case (org_id/environment_id)", async () => {
    const { payload } = partes(await emitirAwx());
    expect(payload.scope).toEqual({ org_id: "org-1", environment_id: "env-1" });
  });

  it("nbf recuado pela tolerância de relógio", async () => {
    const { payload } = partes(await emitirAwx());
    expect(payload.iat - payload.nbf).toBe(TOLERANCIA_RELOGIO_SEGUNDOS);
  });

  it("rejeita audiência vazia — configuração inválida", async () => {
    await expect(emitirAwx({ audiencia: "" }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
    await expect(emitirAwx({ audiencia: "   " }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
  });

  it("rejeita execution_id vazio — obrigatório no bind", async () => {
    await expect(emitirAwx({ executionId: "" }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
    await expect(emitirAwx({ executionId: "  " }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
  });

  it("rejeita audiência igual a CLAIM_AUDIENCE do worker", async () => {
    process.env["CLAIM_AUDIENCE"] = "netops-worker:inst-a";
    await expect(emitirAwx({ audiencia: "netops-worker:inst-a" }))
      .rejects.toMatchObject({ kind: "configuracao_invalida" });
  });

  it("aceita audiência diferente de CLAIM_AUDIENCE mesmo se env definida", async () => {
    process.env["CLAIM_AUDIENCE"] = "netops-worker:inst-a";
    const token = await emitirAwx({ audiencia: AUD_AWX });
    expect(token.split(".")).toHaveLength(3);
  });

  it("cofre indisponível NÃO emite claim AWX — falha fechada", async () => {
    const fora: AssinadorTransit = {
      latestVersion: () => Promise.resolve(1),
      sign: () => Promise.reject(new VaultError("fora", "indisponivel")),
    };
    await expect(emitirAwx({}, fora))
      .rejects.toMatchObject({ kind: "cofre_indisponivel" });
  });

  it("jti único por emissão", async () => {
    const a = partes(await emitirAwx()).payload.jti;
    const b = partes(await emitirAwx()).payload.jti;
    expect(a).not.toBe(b);
  });

  it("jti fixo quando fornecido no contexto", async () => {
    const { payload } = partes(await emitirAwx({ jti: "fixo-jti" }));
    expect(payload.jti).toBe("fixo-jti");
  });
});
