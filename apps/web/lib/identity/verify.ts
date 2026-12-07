import type postgres from "postgres";

/**
 * T120 · Verificação de identidade de serviço (FR-033, SR-005, ADR-0010).
 *
 * QUEM VERIFICA É A APLICAÇÃO, e isso não é detalhe de organização de código.
 * `service_identity` vive no PostgreSQL, e FR-019 proíbe o worker de acessá-lo.
 * A primeira redação do ADR-0010 punha o worker consultando a tabela — colidia
 * frontalmente com o isolamento, e uma das duas coisas tinha de ceder. Não pode
 * ser o isolamento: é ele que garante que a única forma de um evento do worker
 * chegar à trilha seja a ingestão verificada.
 *
 * A divisão que restou: a aplicação verifica aqui e assina uma claim de curta
 * duração (T121); o worker valida assinatura, expiração e audiência, e nada
 * mais.
 *
 * SEM CACHE. Perfil e estado vêm do banco a cada chamada, como manda o
 * princípio que sustenta `resolvePrincipal`: uma identidade revogada às 10h não
 * pode continuar passando às 10h05 porque alguém guardou o resultado.
 *
 * A RECUSA É DEVOLVIDA, NUNCA LANÇADA. Recusa de identidade é evento de
 * segurança e precisa sobreviver à resposta — lançar faria o rollback levar o
 * registro junto, e a tentativa sumiria justamente no caso que mais importa.
 */

/** Por que a identidade foi recusada. Cada motivo pede uma ação diferente. */
export type MotivoRecusa =
  /** Nenhuma linha com esse subject DN. Emitir certificado não basta: é preciso registrar (T119). */
  | "identidade_desconhecida"
  /** O DN existe, mas a impressão não confere — certificado trocado sem rotação registrada. */
  | "impressao_divergente"
  /** Registrada e revogada. Não volta: registre uma identidade nova. */
  | "identidade_revogada"
  /** Reconhecida, mas sem a ação pedida em `authorized_actions`. */
  | "acao_nao_autorizada";

export type IdentidadeVerificada = {
  ok: true;
  id: string;
  name: string;
  /** Ações que ESTA identidade pode pedir — a claim carrega isto, não perfil. */
  authorizedActions: readonly string[];
};

export type Verificacao = IdentidadeVerificada | { ok: false; reason: MotivoRecusa };

/**
 * Impressões chegam de fontes diferentes — `openssl`, biblioteca de TLS,
 * cadastro — e divergem em caixa e separador. `AA:BB` e `aabb` são a mesma
 * impressão, e tratá-las como diferentes recusaria certificado válido; compará-
 * las cruas seria uma recusa que ninguém consegue diagnosticar.
 */
export function normalizarImpressao(fingerprint: string): string {
  return fingerprint.replace(/[^0-9a-fA-F]/g, "").toLowerCase();
}

/**
 * Verifica a identidade apresentada e a autorização para a ação pedida.
 *
 * Os quatro desfechos negativos são DISTINTOS de propósito. Confundir
 * "revogada" com "desconhecida" manda quem investiga para o lugar errado: a
 * primeira pede uma identidade nova, a segunda pede o registro que faltou.
 */
export async function verifyServiceIdentity(
  tx: postgres.TransactionSql,
  apresentado: { subjectDn: string; fingerprintSha256: string },
  acaoPedida: string,
): Promise<Verificacao> {
  // Consulta única, pelo DN. A impressão é comparada aqui e não no `where`
  // porque o motivo da recusa importa: filtrar pelos dois devolveria zero linhas
  // e o chamador não saberia distinguir "não existe" de "certificado trocado".
  const [linha] = await tx<{
    id: string;
    name: string;
    fingerprint_sha256: string;
    status: string;
    authorized_actions: string[];
  }[]>`
    select id, name, fingerprint_sha256, status, authorized_actions
      from service_identity
     where subject_dn = ${apresentado.subjectDn}`;

  if (!linha) return { ok: false, reason: "identidade_desconhecida" };

  // Revogada antes de impressão: uma identidade revogada não deve produzir
  // "impressão divergente" só porque alguém tentou com o certificado novo.
  if (linha.status !== "ativa") return { ok: false, reason: "identidade_revogada" };

  if (
    normalizarImpressao(linha.fingerprint_sha256) !==
    normalizarImpressao(apresentado.fingerprintSha256)
  ) {
    return { ok: false, reason: "impressao_divergente" };
  }

  // Mínimo privilégio: reconhecer a identidade não é autorizá-la a tudo.
  if (!linha.authorized_actions.includes(acaoPedida)) {
    return { ok: false, reason: "acao_nao_autorizada" };
  }

  return {
    ok: true,
    id: linha.id,
    name: linha.name,
    authorizedActions: linha.authorized_actions,
  };
}
