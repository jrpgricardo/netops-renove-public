import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import { decide } from "@/lib/rbac/engine.js";
import type { Scope } from "@/lib/scope/context.js";
import { METHODS, type AuthMethod } from "@/lib/vault/methods.js";
import { validarDestinoDeConector } from "./allowlist.js";
import type { Alvo, Ator, DesfechoDaPonte, MotivoNegado } from "./types.js";

/**
 * T323 · **A EXCEÇÃO** — o único caminho de leitura de valor de segredo na
 * aplicação inteira (ADR-0016, emenda ao Princípio I da Constitution).
 *
 * A regra da plataforma é que **a aplicação não tem caminho de leitura de valor
 * de segredo**. Este arquivo é a exceção nomeada, aprovada, e o texto abaixo é
 * o da ADR-0016 — reproduzido aqui porque quem edita este arquivo precisa ler
 * os limites antes de mexer, e não depois.
 *
 * ## Os seis guardas — nesta ordem, e todos antes de resolver
 *
 * 1. **RBAC** — o chamador tem `connector.check`.
 * 2. **Tenant** — o conector pertence à organização ativa.
 * 3. **Ambiente** — pertence ao ambiente ativo.
 * 4. **Conector** — existe, está ativo e não foi arquivado.
 * 5. **Credencial** — está referenciada pelo conector e é do mesmo ambiente.
 * 6. **Allowlist de destino** — o endereço está entre os destinos autorizados.
 *
 * **Falhar qualquer uma impede a leitura.** A resolução acontece depois da
 * sexta, nunca antes — e a ordem importa: validar o destino só depois de já ter
 * o segredo em memória seria tê-lo lido para descobrir que não deveria.
 *
 * ## Os limites do valor resolvido
 *
 * | Limite | Regra |
 * |---|---|
 * | Onde vive | Apenas em memória, pelo tempo da requisição |
 * | Onde NUNCA aparece | Log, resposta HTTP, trilha, fila, banco, arquivo, métrica |
 * | Para onde vai | Somente ao worker, pelo canal mTLS interno |
 * | No worker | Usado na conexão e descartado imediatamente |
 * | Registro | Cada invocação gera evento sanitizado: quem, qual conector, quando — nunca o valor |
 * | Superfície pública | Nenhuma rota HTTP obtém ou devolve o segredo |
 *
 * ## O que esta decisão NÃO autoriza
 *
 * - **Nenhum segundo chamador.** Este é o caminho único, e
 *   `connector-secret-bridge.spec.ts` reprova qualquer outro módulo que importe
 *   este arquivo. O risco não é o caminho existir; é ele ganhar companhia.
 * - **Nenhuma leitura fora da verificação de conector.**
 * - **Nenhum acesso do worker ao cofre.**
 * - **Nenhuma persistência.** Nem cache, nem memória compartilhada, nem fila —
 *   nem "para evitar uma segunda leitura".
 *
 * ## Por que o cliente HTTP do cofre está AQUI e não em `lib/vault`
 *
 * Porque `Vault` não tem — e não pode ganhar — um método `read()`. Um método na
 * interface seria chamável por qualquer módulo, e a garantia viraria disciplina
 * de revisão. A leitura mora neste arquivo, sem export do transporte: para
 * chamá-la é preciso importar **este** módulo, que é justamente o que o teste
 * de chamador único vigia.
 */

/**
 * Falha do TRANSPORTE do cofre, interna a este módulo. Nunca escapa: o
 * chamador recebe uma recusa devolvida, não uma exceção — ver `DesfechoDaPonte`.
 */
class FalhaDeCofre extends Error {
  constructor(readonly motivo: MotivoNegado) {
    super(motivo);
    this.name = "FalhaDeCofre";
  }
}

type LinhaDoConector = {
  id: string;
  kind: string;
  base_url: string;
  status: string;
  timeout_ms: number;
  credential_id: string;
  cred_status: string | null;
  cred_env: string | null;
  vault_path: string | null;
  vault_version: number | null;
  auth_method: string | null;
};

/**
 * Lê o valor no cofre. **Privada de propósito** — não é exportada, e por isso
 * não existe caminho de chamada que não passe pelos seis guardas acima.
 */
async function lerDoCofre(
  path: string,
  version: number,
  campo: string,
  env: Partial<Record<string, string>> = process.env,
): Promise<string> {
  const addr = env.BAO_ADDR;
  const token = env.BAO_TOKEN;
  const mount = env.BAO_MOUNT ?? "secret";
  if (!addr || !token) throw new FalhaDeCofre("cofre_indisponivel");

  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), 5_000);
  let resposta: Response;
  try {
    resposta = await fetch(`${addr}/v1/${mount}/data/${path}?version=${version}`, {
      headers: { "X-Vault-Token": token },
      signal: controle.signal,
    });
  } catch {
    throw new FalhaDeCofre("cofre_indisponivel");
  } finally {
    clearTimeout(relogio);
  }

  if (resposta.status === 404) throw new FalhaDeCofre("segredo_inexistente");
  if (!resposta.ok) throw new FalhaDeCofre("cofre_indisponivel");

  const corpo = (await resposta.json()) as { data?: { data?: Record<string, unknown> } };
  const valor = corpo.data?.data?.[campo];
  // A mensagem descreve a REGRA, nunca o que veio: um corpo de erro ecoado
  // poderia trazer o próprio valor de volta pela porta dos fundos.
  if (typeof valor !== "string" || valor.length === 0) {
    throw new FalhaDeCofre("segredo_inexistente");
  }
  return valor;
}

/**
 * Resolve o segredo para UMA verificação de conector.
 *
 * A auditoria é gravada **na mesma transação** que o chamador vai usar para
 * gravar o resultado (FR-047). Falhar ao registrar reverte tudo: uma leitura de
 * segredo sem registro é exatamente o que a exceção não pode produzir.
 */
export async function resolverSegredoParaVerificacao(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
): Promise<DesfechoDaPonte> {
  // ---- Guarda 1: RBAC. Antes de qualquer consulta: uma sondagem que responde
  // "não existe" para quem não pode nem perguntar já é informação vazada.
  const decisao = decide(ator.principal, "connector.check");
  if (!decisao.allowed) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "sem_permissao");
    return { ok: false, motivo: "sem_permissao" };
  }

  // ---- Guardas 2 e 3: tenant e ambiente.
  //
  // Não há `where org_id = ...` aqui: a RLS impõe o par, e a consulta volta
  // vazia quando o conector é de outro escopo. Um filtro na aplicação
  // duplicaria a regra e esconderia o dia em que a política parasse de valer.
  const [linha] = await tx<LinhaDoConector[]>`
    select c.id, c.kind, c.base_url, c.status, c.credential_id,
           -- FR-046: o do conector quando ele declara; o do ambiente quando não.
           -- O coalesce mora aqui, na mesma consulta, para que ninguém possa
           -- mudar o padrão do ambiente entre uma leitura e a outra.
           coalesce(c.timeout_ms, e.connector_timeout_ms) as timeout_ms,
           k.status         as cred_status,
           k.environment_id::text as cred_env,
           k.vault_path, k.vault_version, k.auth_method
      from connector c
      join environment e on e.id = c.environment_id
      left join credential k on k.id = c.credential_id
     where c.id = ${connectorId}`;

  // ---- Guarda 4: o conector existe e está ativo.
  if (!linha) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_inexistente");
    return { ok: false, motivo: "conector_inexistente" };
  }
  if (linha.status !== "ativo") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_arquivado");
    return { ok: false, motivo: "conector_arquivado" };
  }

  // ---- Guarda 5: a credencial existe, está ativa e é do MESMO ambiente.
  //
  // A chave estrangeira composta (0021) já impede a associação errada na
  // gravação. A verificação aqui é a segunda tranca: se algum dia alguém
  // remover a restrição, este caminho continua recusando em vez de resolver um
  // segredo de outro ambiente.
  if (!linha.cred_status || !linha.vault_path || linha.vault_version === null) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  if (linha.cred_status !== "ativa") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_revogada");
    return { ok: false, motivo: "credencial_revogada" };
  }
  if (linha.cred_env !== escopo.environmentId) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, connectorId, "credencial_de_outro_ambiente");
    return { ok: false, motivo: "credencial_de_outro_ambiente" };
  }

  // ---- Guarda 6: allowlist de destino. **A última antes de resolver.**
  const veredito = validarDestinoDeConector(linha.base_url);
  if (!veredito.ok) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "destino_nao_autorizado");
    return { ok: false, motivo: "destino_nao_autorizado" };
  }

  // ---- Só agora. Seis guardas atrás, nenhum pulado.
  const authMethod = linha.auth_method as AuthMethod;
  const campo = METHODS[authMethod]?.secretField;
  if (!campo) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }

  // A falha de TRANSPORTE do cofre também vira recusa devolvida, pela mesma
  // razão: um `throw` aqui reverteria as negativas já gravadas nesta transação.
  let valor: string;
  try {
    valor = await lerDoCofre(linha.vault_path, linha.vault_version, campo);
  } catch (erro) {
    const motivo = erro instanceof FalhaDeCofre ? erro.motivo : "cofre_indisponivel";
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, motivo);
    return { ok: false, motivo };
  }

  // Toda invocação bem-sucedida também é registrada. `purpose` fecha o
  // "para quê" sem abrir o "o quê": a trilha responde quem pediu o segredo, de
  // qual conector e quando — e nada mais (lista de permissão em redact.ts).
  await recordAudit(tx, escopo, {
    action: "connector.secret_access",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "connector",
    targetId: connectorId,
    params: {
      connector_id: connectorId,
      credential_id: linha.credential_id,
      purpose: "connector_check",
    },
    correlationId,
  });

  const alvo: Alvo = {
    connectorId: linha.id,
    kind: linha.kind,
    baseUrl: linha.base_url,
    timeoutMs: linha.timeout_ms,
    credentialId: linha.credential_id,
    segredo: { valor, authMethod },
  };
  return { ok: true, alvo };
}

/** Resolve segredo para sync Nautobot (ADR-0022, purpose=connector_sync). */
export async function resolverSegredoParaSync(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
): Promise<DesfechoDaPonte> {
  const decisao = decide(ator.principal, "connector.sync");
  if (!decisao.allowed) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "sem_permissao");
    return { ok: false, motivo: "sem_permissao" };
  }

  const [linha] = await tx<LinhaDoConector[]>`
    select c.id, c.kind, c.base_url, c.status, c.credential_id,
           coalesce(c.timeout_ms, e.connector_timeout_ms) as timeout_ms,
           k.status         as cred_status,
           k.environment_id::text as cred_env,
           k.vault_path, k.vault_version, k.auth_method
      from connector c
      join environment e on e.id = c.environment_id
      left join credential k on k.id = c.credential_id
     where c.id = ${connectorId}`;

  if (!linha) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_inexistente");
    return { ok: false, motivo: "conector_inexistente" };
  }
  if (linha.status !== "ativo") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_arquivado");
    return { ok: false, motivo: "conector_arquivado" };
  }
  if (!linha.cred_status || !linha.vault_path || linha.vault_version === null) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  if (linha.cred_status !== "ativa") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_revogada");
    return { ok: false, motivo: "credencial_revogada" };
  }
  if (linha.cred_env !== escopo.environmentId) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, connectorId, "credencial_de_outro_ambiente");
    return { ok: false, motivo: "credencial_de_outro_ambiente" };
  }

  const veredito = validarDestinoDeConector(linha.base_url);
  if (!veredito.ok) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "destino_nao_autorizado");
    return { ok: false, motivo: "destino_nao_autorizado" };
  }

  const authMethod = linha.auth_method as AuthMethod;
  const campo = METHODS[authMethod]?.secretField;
  if (!campo) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }

  let valor: string;
  try {
    valor = await lerDoCofre(linha.vault_path, linha.vault_version, campo);
  } catch (erro) {
    const motivo = erro instanceof FalhaDeCofre ? erro.motivo : "cofre_indisponivel";
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, motivo);
    return { ok: false, motivo };
  }

  await recordAudit(tx, escopo, {
    action: "connector.secret_access",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "connector",
    targetId: connectorId,
    params: {
      connector_id: connectorId,
      credential_id: linha.credential_id,
      purpose: "connector_sync",
    },
    correlationId,
  });

  const alvo: Alvo = {
    connectorId: linha.id,
    kind: linha.kind,
    baseUrl: linha.base_url,
    timeoutMs: linha.timeout_ms,
    credentialId: linha.credential_id,
    segredo: { valor, authMethod },
  };
  return { ok: true, alvo };
}

/** Resolve segredo para leitura Oxidized (0051, purpose=oxidized_read). */
export async function resolverSegredoParaLeituraOxidized(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
): Promise<DesfechoDaPonte> {
  const decisao = decide(ator.principal, "device.raw_output.read");
  if (!decisao.allowed) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "sem_permissao");
    return { ok: false, motivo: "sem_permissao" };
  }

  const [linha] = await tx<LinhaDoConector[]>`
    select c.id, c.kind, c.base_url, c.status, c.credential_id,
           coalesce(c.timeout_ms, e.connector_timeout_ms) as timeout_ms,
           k.status         as cred_status,
           k.environment_id::text as cred_env,
           k.vault_path, k.vault_version, k.auth_method
      from connector c
      join environment e on e.id = c.environment_id
      left join credential k on k.id = c.credential_id
     where c.id = ${connectorId}`;

  if (!linha) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_inexistente");
    return { ok: false, motivo: "conector_inexistente" };
  }
  if (linha.kind !== "oxidized") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_tipo_errado");
    return { ok: false, motivo: "conector_tipo_errado" };
  }
  if (linha.status !== "ativo") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "conector_arquivado");
    return { ok: false, motivo: "conector_arquivado" };
  }
  if (!linha.cred_status || !linha.vault_path || linha.vault_version === null) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }
  if (linha.cred_status !== "ativa") {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_revogada");
    return { ok: false, motivo: "credencial_revogada" };
  }
  if (linha.cred_env !== escopo.environmentId) {
    await registrarNegativa(
      tx, escopo, ator, correlationId, connectorId, "credencial_de_outro_ambiente");
    return { ok: false, motivo: "credencial_de_outro_ambiente" };
  }

  const veredito = validarDestinoDeConector(linha.base_url);
  if (!veredito.ok) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "destino_nao_autorizado");
    return { ok: false, motivo: "destino_nao_autorizado" };
  }

  const authMethod = linha.auth_method as AuthMethod;
  const campo = METHODS[authMethod]?.secretField;
  if (!campo) {
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, "credencial_inexistente");
    return { ok: false, motivo: "credencial_inexistente" };
  }

  let valor: string;
  try {
    valor = await lerDoCofre(linha.vault_path, linha.vault_version, campo);
  } catch (erro) {
    const motivo = erro instanceof FalhaDeCofre ? erro.motivo : "cofre_indisponivel";
    await registrarNegativa(tx, escopo, ator, correlationId, connectorId, motivo);
    return { ok: false, motivo };
  }

  await recordAudit(tx, escopo, {
    action: "connector.secret_access",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "connector",
    targetId: connectorId,
    params: {
      connector_id: connectorId,
      credential_id: linha.credential_id,
      purpose: "oxidized_read",
    },
    correlationId,
  });

  const alvo: Alvo = {
    connectorId: linha.id,
    kind: linha.kind,
    baseUrl: linha.base_url,
    timeoutMs: linha.timeout_ms,
    credentialId: linha.credential_id,
    segredo: { valor, authMethod },
  };
  return { ok: true, alvo };
}

/**
 * A negativa é evento de segurança e precisa **sobreviver à resposta**.
 *
 * Ela é gravada e a função **devolve** a recusa em vez de lançá-la. A primeira
 * versão deste arquivo lançava, e o teste de integração mostrou o resultado: a
 * exceção subia pela transação, o rollback levava o registro junto, e a trilha
 * ficava sem nenhum sinal de que alguém tentou resolver um segredo sem poder.
 * É a regra que a Constitution escreve com todas as letras.
 */
async function registrarNegativa(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
  motivo: MotivoNegado,
): Promise<void> {
  await recordAudit(tx, escopo, {
    action: "connector.secret_access",
    outcome: "negado",
    actorId: ator.userId,
    targetType: "connector",
    targetId: connectorId,
    params: { connector_id: connectorId, purpose: `negado:${motivo}` },
    correlationId,
  });
}
