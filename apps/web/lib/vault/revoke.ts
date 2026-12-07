import type postgres from "postgres";
import type { Vault } from "./client.js";
import { VaultError } from "./client.js";
import { recordAudit } from "../audit/writer.js";
import type { AuthMethod } from "./methods.js";
import { METHODS } from "./methods.js";

/**
 * T057 · Revogação irreversível (FR-051, SC-021).
 *
 * Duas coisas acontecem aqui e a ordem entre elas foi escolhida, não herdada:
 *
 *   1. o segredo é destruído no cofre — todas as versões, sem lixeira;
 *   2. a credencial é marcada `revogada` no banco, junto com o registro de
 *      auditoria, na mesma transação.
 *
 * A destruição vem PRIMEIRO porque ela é a operação que não tem volta. Se o
 * banco falhar depois dela, o resultado é uma credencial marcada como ativa
 * cujo segredo já não existe — inútil, detectável e corrigível. Se a ordem
 * fosse a inversa e o cofre falhasse, o resultado seria uma credencial marcada
 * como revogada cujo segredo continua válido no cofre: alguém acreditaria numa
 * revogação que não aconteceu, que é o pior dos dois estados possíveis.
 *
 * Não existe função de reativação neste arquivo nem em nenhum outro. Uma
 * credencial revogada que voltasse a funcionar esvaziaria a garantia que a
 * palavra promete a quem a usa depois de um vazamento.
 */

export class ConfirmationRequiredError extends Error {
  constructor(public readonly briefing: RevocationBriefing) {
    super("revogação exige confirmação explícita");
    this.name = "ConfirmationRequiredError";
  }
}

/**
 * O que o operador vê ANTES de confirmar. Apelido, escopo, método e impacto —
 * e nenhum segredo, porque não há caminho de leitura que pudesse produzi-lo
 * mesmo se alguém quisesse exibi-lo (SR-008).
 */
export type RevocationBriefing = {
  credentialId: string;
  alias: string;
  authMethod: AuthMethod;
  methodLabel: string;
  orgId: string;
  environmentId: string;
  environmentSlug: string;
  ownerLogin: string;
  currentVersion: number;
  createdAt: Date;
  /** Advertência exigida por FR-051, em texto, para a interface exibir. */
  warning: string;
  irreversible: true;
};

const ADVERTENCIA =
  "Esta operação destrói TODAS as versões do segredo no cofre e NÃO PODE SER DESFEITA. " +
  "A credencial permanece registrada, com estado 'revogada', apenas para a auditoria. " +
  "Não existe reativação: para voltar a usar este acesso será preciso criar uma credencial nova.";

export async function briefRevocation(
  tx: postgres.TransactionSql,
  credentialId: string,
): Promise<RevocationBriefing> {
  const [row] = await tx<
    {
      id: string;
      alias: string;
      auth_method: AuthMethod;
      org_id: string;
      environment_id: string;
      environment_slug: string;
      owner_login: string;
      vault_version: number;
      created_at: Date;
      status: string;
    }[]
  >`
    select c.id, c.alias, c.auth_method, c.org_id, c.environment_id,
           e.slug as environment_slug, u.login as owner_login,
           c.vault_version, c.created_at, c.status
      from credential c
      join environment e on e.id = c.environment_id
      join app_user   u on u.id = c.owner_user_id
     where c.id = ${credentialId}`;

  if (!row) throw new VaultError("credencial não encontrada no escopo", "nao_encontrado");
  if (row.status !== "ativa") {
    throw new VaultError("credencial não está ativa", "invalido");
  }

  return {
    credentialId: row.id,
    alias: row.alias,
    authMethod: row.auth_method,
    methodLabel: METHODS[row.auth_method].label,
    orgId: row.org_id,
    environmentId: row.environment_id,
    environmentSlug: row.environment_slug,
    ownerLogin: row.owner_login,
    currentVersion: row.vault_version,
    createdAt: row.created_at,
    warning: ADVERTENCIA,
    irreversible: true,
  };
}

export type RevocationResult = {
  credentialId: string;
  versionsDestroyed: number;
};

/**
 * Executa a revogação. `confirmed` precisa ser explicitamente `true`: um
 * parâmetro ausente, `undefined` ou qualquer outro valor recusa a operação e
 * devolve o resumo do que seria destruído.
 */
export async function revokeCredential(
  tx: postgres.TransactionSql,
  vault: Vault,
  args: {
    credentialId: string;
    confirmed: unknown;
    actorId: string;
    correlationId: string;
  },
): Promise<RevocationResult> {
  const briefing = await briefRevocation(tx, args.credentialId);
  if (args.confirmed !== true) throw new ConfirmationRequiredError(briefing);

  const [ref] = await tx<{ vault_path: string }[]>`
    select vault_path from credential where id = ${args.credentialId}`;
  if (!ref) throw new VaultError("credencial não encontrada no escopo", "nao_encontrado");

  // Irreversível a partir daqui.
  const destruidas = await vault.destroyAll(ref.vault_path);

  await tx`
    update credential
       set status = 'revogada', revoked_at = now()
     where id = ${args.credentialId}`;

  await recordAudit(
    tx,
    { orgId: briefing.orgId, environmentId: briefing.environmentId },
    {
      action: "credential.revoke",
      outcome: "sucesso",
      actorId: args.actorId,
      targetType: "credential",
      targetId: args.credentialId,
      // A lista de permissão de `credential.revoke` aceita apenas estes dois
      // campos. A referência do cofre é caminho, não valor: identifica onde o
      // segredo esteve, e é o que permite conferir a destruição na trilha do
      // próprio cofre.
      params: {
        credential_id: args.credentialId,
        vault_versions_destroyed: destruidas,
        vault_path: ref.vault_path,
      },
      correlationId: args.correlationId,
    },
  );

  return { credentialId: args.credentialId, versionsDestroyed: destruidas };
}
