import { createPublicKey, verify } from "node:crypto";
import { KID_PREFIXO, TOLERANCIA_RELOGIO_SEGUNDOS, type Escopo } from "./claim.js";

/**
 * T216 · Validação da claim interna PELA APLICAÇÃO (FR-020, FR-033, US2/AC2).
 *
 * Gêmeo em TypeScript de `netops_worker/identity/claim.py`, e pela mesma razão:
 * o escopo de um evento ingerido não pode vir do corpo. **Nunca confiar em
 * `org_id` no corpo** — quem manda o corpo é quem se quer verificar.
 *
 * Até 2026-08-30 a ingestão passava `null` como escopo verificado, e todo evento
 * do worker caía em escopo de sistema. Não havia vazamento, mas US2/AC2 — "com
 * identidade e escopo verificados, o evento é registrado no escopo verificado" —
 * era inalcançável. Decisão do responsável pelo produto: **o escopo vem da
 * claim que a própria aplicação assinou**.
 *
 * A ordem das checagens é deliberada: forma, algoritmo, chave e assinatura vêm
 * ANTES de qualquer leitura do conteúdo. Ler `exp` de um token não verificado
 * seria decidir com base no que o remetente escreveu.
 */

const ALG_ACEITO = "EdDSA";

export type MotivoRecusa =
  | "formato_invalido"
  | "algoritmo_nao_aceito"
  | "chave_desconhecida"
  | "assinatura_invalida"
  | "audiencia_incorreta"
  | "expirada"
  | "ainda_nao_valida"
  | "escopo_malformado"
  | "sujeito_divergente"
  | "purpose_invalido"
  | "execution_id_ausente"
  | "execution_id_divergente"
  | "audiencia_worker_proibida";

export type ClaimVerificada = {
  sujeito: string;
  acoes: readonly string[];
  /** AUSENTE significa escopo de SISTEMA, nunca curinga. */
  escopo: Escopo | null;
  correlationId: string;
  purpose?: string;
  executionId?: string;
};

export type Verificacao =
  | { ok: true; claim: ClaimVerificada }
  | { ok: false; motivo: MotivoRecusa };

/** Chaves públicas por versão. Público não é segredo. */
export type ChavesPublicas = ReadonlyMap<number, string>;

const b64urlParaBuffer = (s: string): Buffer => Buffer.from(s, "base64url");

/** Ed25519 cru (32 bytes) → chave pública utilizável pelo `node:crypto`. */
function chaveDe(base64: string) {
  const cru = Buffer.from(base64, "base64");
  // Prefixo DER de SubjectPublicKeyInfo para Ed25519. Montá-lo aqui evita
  // depender de um formato de arquivo específico para o material público.
  const der = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    cru,
  ]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

export function verificarClaim(
  token: string,
  chaves: ChavesPublicas,
  audienciaEsperada: string,
  agoraSegundos: number = Math.floor(Date.now() / 1000),
): Verificacao {
  const partes = token.split(".");
  if (partes.length !== 3) return { ok: false, motivo: "formato_invalido" };
  const [cabecalhoB64, corpoB64, assinaturaB64] = partes as [string, string, string];

  let cabecalho: { alg?: unknown; kid?: unknown };
  try {
    cabecalho = JSON.parse(b64urlParaBuffer(cabecalhoB64).toString("utf8")) as typeof cabecalho;
  } catch {
    return { ok: false, motivo: "formato_invalido" };
  }

  // 1. Algoritmo IMPOSTO, nunca aceito do token. Um token que escolhe o próprio
  //    algoritmo escolhe `none` no dia em que alguém esquecer desta linha.
  if (cabecalho.alg !== ALG_ACEITO) return { ok: false, motivo: "algoritmo_nao_aceito" };

  // 2. Chave conhecida pelo `kid`. Desconhecido é recusa — e não tentativa com
  //    todas as chaves, que transformaria rotação em oráculo.
  const kid = typeof cabecalho.kid === "string" ? cabecalho.kid : "";
  const m = new RegExp(`^${KID_PREFIXO}:v(\\d+)$`).exec(kid);
  const versao = m ? Number(m[1]) : NaN;
  const publica = chaves.get(versao);
  if (!publica) return { ok: false, motivo: "chave_desconhecida" };

  // 3. Assinatura, sobre cabeçalho E corpo — é o que torna o `kid` confiável.
  const assinado = Buffer.from(`${cabecalhoB64}.${corpoB64}`, "utf8");
  let valida = false;
  try {
    valida = verify(null, assinado, chaveDe(publica), b64urlParaBuffer(assinaturaB64));
  } catch {
    valida = false;
  }
  if (!valida) return { ok: false, motivo: "assinatura_invalida" };

  // Só agora o conteúdo é lido.
  let corpo: Record<string, unknown>;
  try {
    corpo = JSON.parse(b64urlParaBuffer(corpoB64).toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, motivo: "formato_invalido" };
  }

  if (corpo.aud !== audienciaEsperada) return { ok: false, motivo: "audiencia_incorreta" };

  const exp = typeof corpo.exp === "number" ? corpo.exp : NaN;
  const nbf = typeof corpo.nbf === "number" ? corpo.nbf : NaN;
  if (!Number.isFinite(exp) || !Number.isFinite(nbf)) {
    return { ok: false, motivo: "formato_invalido" };
  }
  // Tolerância nos DOIS sentidos (ADR-0012): comparar cru faria um relógio
  // adiantado dentro da margem recusar claim recém-emitida.
  if (agoraSegundos > exp + TOLERANCIA_RELOGIO_SEGUNDOS) return { ok: false, motivo: "expirada" };
  if (agoraSegundos < nbf - TOLERANCIA_RELOGIO_SEGUNDOS) {
    return { ok: false, motivo: "ainda_nao_valida" };
  }

  const sujeito = typeof corpo.sub === "string" ? corpo.sub : "";
  if (!sujeito) return { ok: false, motivo: "formato_invalido" };

  const acoes = Array.isArray(corpo.actions)
    ? corpo.actions.filter((a): a is string => typeof a === "string")
    : null;
  if (!acoes) return { ok: false, motivo: "formato_invalido" };

  // 4. Escopo: ausente é SISTEMA, nunca curinga. Presente e malformado é
  //    RECUSA — meio escopo não vira "sem escopo", que seria transformar um
  //    erro em permissão mais ampla.
  let escopo: Escopo | null = null;
  if (corpo.scope !== undefined && corpo.scope !== null) {
    // `org_id`/`environment_id` no fio, como o contrato declara e como o
    // validador Python já lia. O gêmeo em TypeScript precisa aceitar o MESMO
    // token que o worker aceita — ler outro formato faria os dois lados
    // concordarem sobre tokens diferentes, que é pior que discordar.
    const bruto = corpo.scope as { org_id?: unknown; environment_id?: unknown };
    if (typeof bruto.org_id !== "string" || typeof bruto.environment_id !== "string") {
      return { ok: false, motivo: "escopo_malformado" };
    }
    escopo = { orgId: bruto.org_id, environmentId: bruto.environment_id };
  }

  return {
    ok: true,
    claim: {
      sujeito,
      acoes,
      escopo,
      correlationId: typeof corpo.correlation_id === "string" ? corpo.correlation_id : "",
      ...(typeof corpo.purpose === "string" ? { purpose: corpo.purpose } : {}),
      ...(typeof corpo.execution_id === "string" ? { executionId: corpo.execution_id } : {}),
    },
  };
}

/**
 * T1043/T1075 · Opção A: verifica claim exclusiva de callback AWX.
 * Rejeita CLAIM_AUDIENCE do worker, purpose ≠ awx_callback, execution_id
 * ausente ou divergente do corpo HTTP.
 */
export function verificarClaimAwxCallback(
  token: string,
  chaves: ChavesPublicas,
  audienciaAwx: string,
  executionIdEsperado: string,
  agoraSegundos: number = Math.floor(Date.now() / 1000),
): Verificacao {
  const workerAud = process.env.CLAIM_AUDIENCE ?? "";
  if (workerAud && audienciaAwx === workerAud) {
    return { ok: false, motivo: "audiencia_worker_proibida" };
  }

  const base = verificarClaim(token, chaves, audienciaAwx, agoraSegundos);
  if (!base.ok) return base;

  if (base.claim.purpose !== "awx_callback") {
    return { ok: false, motivo: "purpose_invalido" };
  }
  if (!base.claim.executionId) {
    return { ok: false, motivo: "execution_id_ausente" };
  }
  if (base.claim.executionId !== executionIdEsperado) {
    return { ok: false, motivo: "execution_id_divergente" };
  }
  if (!base.claim.acoes.includes("awx.callback")) {
    return { ok: false, motivo: "formato_invalido" };
  }
  return base;
}

/**
 * Lê as chaves públicas do diretório que a instalação materializa.
 *
 * O mesmo diretório que o worker monta somente leitura: `netops-claim.v<n>.pub`.
 * A aplicação verifica com a chave PÚBLICA — a privada continua no cofre, e não
 * há caminho de leitura para ela aqui nem em lugar nenhum.
 */
export function lerChavesPublicas(
  diretorio: string,
  listar: (d: string) => string[],
  ler: (caminho: string) => string,
): ChavesPublicas {
  const chaves = new Map<number, string>();
  for (const arquivo of listar(diretorio)) {
    const m = /^netops-claim\.v(\d+)\.pub$/.exec(arquivo);
    if (!m) continue;
    chaves.set(Number(m[1]), ler(`${diretorio}/${arquivo}`).trim());
  }
  return chaves;
}
