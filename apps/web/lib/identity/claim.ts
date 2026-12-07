import { randomUUID } from "node:crypto";
import { VaultError } from "../vault/client.js";
import type { IdentidadeVerificada } from "./verify.js";

/**
 * T121 · Emissão da claim interna assinada (FR-033, SR-008, ADR-0010).
 *
 * A APLICAÇÃO verifica a identidade contra `service_identity` (T120) e assina
 * este token; o worker valida assinatura, expiração e audiência, e nada mais.
 * É a divisão que torna FR-019 possível: o worker não acessa o banco, então
 * precisa receber a verificação já feita, de forma que não possa forjar.
 *
 * A CHAVE PRIVADA NUNCA SAI DO COFRE. A assinatura é feita pelo motor Transit
 * do OpenBao — `transit/sign/<chave>` recebe os bytes e devolve a assinatura. A
 * chave é criada sem `exportable`, propriedade imutável: `transit/export` é
 * recusado pelo próprio cofre, não por disciplina nossa. Não há caminho de
 * leitura, exportação, montagem ou variável de ambiente para ela.
 *
 * O worker verifica com a chave PÚBLICA, que não é segredo e chega a ele como
 * arquivo montado somente leitura — ele não alcança o cofre (ADR-0010).
 */

/** Ed25519: assinatura de 64 bytes, sem curva nem padding a escolher errado. */
const ALG = "EdDSA" as const;

/** Prefixo do `kid`. O sufixo `:v<n>` vem da versão da chave no Transit. */
export const KID_PREFIXO = "netops-claim" as const;

/**
 * 30 segundos, e não 60. O worker aplica tolerância de relógio de ±60 s
 * (ADR-0012); com `exp` de 60 s a janela efetiva chegaria a 120 s, o dobro do
 * teto pedido. Com 30 s, `exp + tolerância` fica em 90 s no pior caso.
 *
 * NÃO alterar este valor para acomodar o callback AWX — esse fluxo usa
 * `TTL_AWX_CALLBACK_SEGUNDOS` e audiência própria (Opção A / T1043).
 */
export const TTL_SEGUNDOS = 30;

/**
 * TTL da claim exclusiva de callback AWX (35 minutos). Job pode levar até o
 * timeout do laboratório; a claim precisa sobreviver ao launch → conclusão →
 * callback. Nunca reutilizar no caminho worker (TTL 30 s).
 */
export const TTL_AWX_CALLBACK_SEGUNDOS = 2100;

/** Propósito obrigatório da claim de callback AWX — não serve a outras rotas. */
export const PURPOSE_AWX_CALLBACK = "awx_callback" as const;

/** Única ação permitida na claim de callback AWX. */
export const ACAO_AWX_CALLBACK = "awx.callback" as const;

/**
 * `nbf` recuado pela mesma tolerância: sem isso, um worker com relógio
 * adiantado dentro da margem aceita rejeitaria claim recém-emitida — e o
 * sintoma ("claim ainda não válida") mandaria alguém investigar o certificado.
 */
export const TOLERANCIA_RELOGIO_SEGUNDOS = 60;

export type Escopo = { orgId: string; environmentId: string };

export type ContextoClaim = {
  audiencia: string;
  correlationId: string;
  escopo?: Escopo;
  deviceId?: string;
  credentialVersion?: number;
  jti?: string;
  /** Opção A — callback AWX: propósito distinto do caminho worker. */
  purpose?: string;
  /** Opção A — bind obrigatório à execução no callback AWX. */
  executionId?: string;
};

export type ClaimPayload = {
  iss: "netops-web";
  /** Específica da instalação: claim de um laboratório não vale em produção. */
  aud: string;
  /** Identidade de serviço VERIFICADA — nunca a alegada pelo chamador. */
  sub: string;
  actions: readonly string[];
  /**
   * AUSENTE significa escopo de SISTEMA, nunca curinga. O worker trata a
   * ausência como "sem tenant", e jamais como "qualquer tenant" — é a diferença
   * entre um evento em escopo de sistema e um vazamento entre organizações.
   */
  /**
   * NO FIO o escopo é `org_id`/`environment_id`, como o contrato declara
   * (`probe-v2.yaml`) e como todo o resto do payload já é: `correlation_id`,
   * `iat`, `nbf`, `exp`. O tipo interno segue camelCase; a conversão acontece
   * na emissão, e é ela que faz o token ser o token do contrato.
   */
  scope?: { org_id: string; environment_id: string };
  correlation_id: string;
  /** Identificador único da emissão. Presente e não verificado neste bloco. */
  jti: string;
  /** Incremento 2 — alvo autorizado da validação (D8). */
  device_id?: string;
  credential_version?: number;
  /** Opção A — propósito da claim (ex.: `awx_callback`). Ausente no caminho worker. */
  purpose?: string;
  /** Opção A — execução à qual a claim de callback está vinculada. */
  execution_id?: string;
  iat: number;
  nbf: number;
  exp: number;
};

export class ClaimError extends Error {
  constructor(
    message: string,
    readonly kind: "cofre_indisponivel" | "configuracao_invalida",
  ) {
    super(message);
    this.name = "ClaimError";
  }
}

/** O que a emissão precisa do cofre. Contrato de domínio: o duplo implementa. */
export interface AssinadorTransit {
  /** Assina os bytes e devolve `vault:vN:<base64>`. A chave não sai daqui. */
  sign(input: Uint8Array): Promise<string>;
  /** Versão corrente da chave. Metadado público, usado no `kid` do header. */
  latestVersion(): Promise<number>;
}

const b64url = (b: Uint8Array | string): string =>
  Buffer.from(b as never).toString("base64url");

/**
 * Converte `vault:v2:<base64 padrão>` no par (versão, bytes).
 *
 * O prefixo do Transit carrega a VERSÃO DA CHAVE, e é dele que sai o `kid` do
 * JWT — sem isso a rotação exigiria um segundo canal para dizer ao worker qual
 * chave usar. O corpo vem em base64 PADRÃO; JWT exige base64url, e converter é
 * obrigatório: `+` e `/` quebrariam o token no transporte.
 */
export function decodificarAssinatura(assinatura: string): { versao: number; bytes: Buffer } {
  const m = /^vault:v(\d+):(.+)$/.exec(assinatura);
  if (!m) {
    throw new ClaimError(
      "assinatura do Transit em formato inesperado; esperado vault:v<n>:<base64>",
      "configuracao_invalida",
    );
  }
  return { versao: Number(m[1]), bytes: Buffer.from(m[2]!, "base64") };
}

export async function emitirClaim(
  assinador: AssinadorTransit,
  identidade: IdentidadeVerificada,
  contexto: ContextoClaim,
  agoraMs: number = Date.now(),
): Promise<string> {
  const iat = Math.floor(agoraMs / 1000);

  const payload: ClaimPayload = {
    iss: "netops-web",
    aud: contexto.audiencia,
    sub: identidade.name,
    actions: identidade.authorizedActions,
    // `scope` só entra quando existe. Emitir `scope: null` faria o worker ter
    // de distinguir nulo de ausente, e a diferença não deve existir.
    //
    // A conversão para `org_id`/`environment_id` NÃO é cosmética: até
    // 2026-08-30 a aplicação emitia camelCase e o validador Python recusava o
    // token inteiro como `formato_invalido`. Ninguém viu porque o caminho não
    // tinha chamador em produção — o escopo na claim nasceu em T216 e só passou
    // a ser exercido agora, pela verificação de conector. A validação ponta a
    // ponta do 1B foi quem pegou.
    ...(contexto.escopo
      ? {
          scope: {
            org_id: contexto.escopo.orgId,
            environment_id: contexto.escopo.environmentId,
          },
        }
      : {}),
    correlation_id: contexto.correlationId,
    jti: contexto.jti ?? randomUUID(),
    ...(contexto.deviceId ? { device_id: contexto.deviceId } : {}),
    ...(contexto.credentialVersion !== undefined
      ? { credential_version: contexto.credentialVersion }
      : {}),
    ...(contexto.purpose ? { purpose: contexto.purpose } : {}),
    ...(contexto.executionId ? { execution_id: contexto.executionId } : {}),
    iat,
    nbf: iat - TOLERANCIA_RELOGIO_SEGUNDOS,
    exp: iat + TTL_SEGUNDOS,
  };

  const corpo = b64url(JSON.stringify(payload));

  const montar = (versao: number) =>
    `${b64url(JSON.stringify({ alg: ALG, typ: "JWT", kid: `${KID_PREFIXO}:v${versao}` }))}.${corpo}`;

  // O `kid` precisa entrar no header ANTES de assinar, porque o header faz
  // parte do material assinado — é o que torna o token um JWT de verdade, e não
  // um formato nosso com a versão pendurada no fim.
  //
  // A versão vem de `latestVersion()`, metadado público que o assinador guarda
  // entre chamadas: consultá-lo a cada emissão dobraria as idas ao cofre no
  // caminho quente, por um dado que só muda quando alguém rotaciona.
  const assinar = async (entrada: string) => {
    try {
      return await assinador.sign(Buffer.from(entrada, "utf8"));
    } catch (e) {
      // Cofre fora não emite claim, e o preflight devolve `cofre_indisponivel`
      // — um dos quatro desfechos de FR-035. Falha fechada: sem claim, nada
      // atravessa a fronteira.
      if (e instanceof VaultError && e.kind === "indisponivel") {
        throw new ClaimError("cofre indisponível para assinar a claim", "cofre_indisponivel");
      }
      if (e instanceof ClaimError) throw e;
      throw new ClaimError(
        `falha ao assinar a claim: ${e instanceof Error ? e.name : "erro desconhecido"}`,
        "cofre_indisponivel",
      );
    }
  };

  let versaoEsperada: number;
  try {
    versaoEsperada = await assinador.latestVersion();
  } catch (e) {
    if (e instanceof ClaimError) throw e;
    throw new ClaimError("cofre indisponível para consultar a chave", "cofre_indisponivel");
  }

  let assinado = montar(versaoEsperada);
  const primeira = decodificarAssinatura(await assinar(assinado));
  const versao = primeira.versao;
  let bytes = primeira.bytes;

  // Rotação entre a leitura da versão e a assinatura: o Transit assina com a
  // versão corrente, que pode já não ser a que foi para o `kid`. Reassina uma
  // vez com o header certo — token com `kid` mentindo sobre a chave é pior que
  // uma chamada a mais numa janela de segundos.
  if (versao !== versaoEsperada) {
    assinado = montar(versao);
    const refeito = decodificarAssinatura(await assinar(assinado));
    if (refeito.versao !== versao) {
      throw new ClaimError(
        "versão da chave mudou duas vezes durante a emissão; tente novamente",
        "cofre_indisponivel",
      );
    }
    bytes = refeito.bytes;
  }

  return `${assinado}.${b64url(bytes)}`;
}

/**
 * T1043/T1075 · Opção A: claim exclusiva de callback AWX.
 *
 * - audiência própria (nunca `CLAIM_AUDIENCE` do worker)
 * - `purpose=awx_callback`
 * - `execution_id` obrigatório
 * - TTL 35 min
 * - `actions` forçadas a `["awx.callback"]` — a identidade mTLS do lab deve
 *   casar o `sub` na verificação da rota
 */
export async function emitirClaimAwxCallback(
  assinador: AssinadorTransit,
  identidade: IdentidadeVerificada,
  contexto: {
    audiencia: string;
    correlationId: string;
    escopo: Escopo;
    executionId: string;
    jti?: string;
  },
  agoraMs: number = Date.now(),
): Promise<string> {
  if (!contexto.audiencia.trim()) {
    throw new ClaimError("audiência de callback AWX ausente", "configuracao_invalida");
  }
  if (!contexto.executionId.trim()) {
    throw new ClaimError("execution_id obrigatório na claim de callback AWX", "configuracao_invalida");
  }
  const workerAud = process.env.CLAIM_AUDIENCE ?? "";
  if (workerAud && contexto.audiencia === workerAud) {
    throw new ClaimError(
      "audiência de callback AWX não pode ser a CLAIM_AUDIENCE do worker",
      "configuracao_invalida",
    );
  }

  const iat = Math.floor(agoraMs / 1000);
  const payload: ClaimPayload = {
    iss: "netops-web",
    aud: contexto.audiencia,
    sub: identidade.name,
    actions: [ACAO_AWX_CALLBACK],
    scope: {
      org_id: contexto.escopo.orgId,
      environment_id: contexto.escopo.environmentId,
    },
    correlation_id: contexto.correlationId,
    jti: contexto.jti ?? randomUUID(),
    purpose: PURPOSE_AWX_CALLBACK,
    execution_id: contexto.executionId,
    iat,
    nbf: iat - TOLERANCIA_RELOGIO_SEGUNDOS,
    exp: iat + TTL_AWX_CALLBACK_SEGUNDOS,
  };

  const corpo = b64url(JSON.stringify(payload));
  const montar = (versao: number) =>
    `${b64url(JSON.stringify({ alg: ALG, typ: "JWT", kid: `${KID_PREFIXO}:v${versao}` }))}.${corpo}`;

  const assinar = async (entrada: string) => {
    try {
      return await assinador.sign(Buffer.from(entrada, "utf8"));
    } catch (e) {
      if (e instanceof VaultError && e.kind === "indisponivel") {
        throw new ClaimError("cofre indisponível para assinar a claim", "cofre_indisponivel");
      }
      if (e instanceof ClaimError) throw e;
      throw new ClaimError(
        `falha ao assinar a claim: ${e instanceof Error ? e.name : "erro desconhecido"}`,
        "cofre_indisponivel",
      );
    }
  };

  let versaoEsperada: number;
  try {
    versaoEsperada = await assinador.latestVersion();
  } catch (e) {
    if (e instanceof ClaimError) throw e;
    throw new ClaimError("cofre indisponível para consultar a chave", "cofre_indisponivel");
  }

  let assinado = montar(versaoEsperada);
  const primeira = decodificarAssinatura(await assinar(assinado));
  let bytes = primeira.bytes;
  if (primeira.versao !== versaoEsperada) {
    assinado = montar(primeira.versao);
    const refeito = decodificarAssinatura(await assinar(assinado));
    if (refeito.versao !== primeira.versao) {
      throw new ClaimError(
        "versão da chave mudou duas vezes durante a emissão; tente novamente",
        "cofre_indisponivel",
      );
    }
    bytes = refeito.bytes;
  }

  return `${assinado}.${b64url(bytes)}`;
}

/** Material que o worker precisa para verificar. Nada aqui é segredo. */
export type MaterialPublico = { versao: number; publicKeyBase64: string };
