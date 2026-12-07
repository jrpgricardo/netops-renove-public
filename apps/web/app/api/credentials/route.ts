import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { credentialPath, VaultError } from "@/lib/vault/client.js";
import { getVault } from "@/lib/vault/provider.js";
import {
  AUTH_METHODS,
  assertSecretShape,
  InvalidSecretError,
  type SecretPayload,
} from "@/lib/vault/methods.js";

/**
 * T055 · Criação em escrita única (FR-022, FR-023, FR-024, SR-007).
 *
 * O segredo entra por aqui uma vez e não volta: é escrito no cofre e o que
 * fica no banco é `vault_path` mais `vault_version`. A resposta devolve
 * metadados — nunca o valor, nunca um eco do que foi enviado, nem em campo de
 * erro (o que também vale para o corpo de validação: as mensagens descrevem a
 * regra, não o dado recebido).
 *
 * Ordem das operações: escreve no cofre ANTES de gravar a referência. O
 * inverso deixaria no banco uma credencial apontando para um caminho vazio —
 * indistinguível de uma credencial válida até alguém tentar usá-la. Se o banco
 * falhar depois da escrita, sobra um segredo órfão no cofre: desperdício, não
 * insegurança, e visível na trilha do cofre.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

const criacao = z
  .object({
    alias: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9 ._-]*$/, "apelido com caracteres não suportados"),
    authMethod: z.enum(AUTH_METHODS),
    secret: z.string().min(1).optional(),
    username: z.string().min(1).max(128).optional(),
    password: z.string().min(1).optional(),
    operationalUnitId: z.string().uuid().nullable().default(null),
    ownerUserId: z.string().uuid().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.authMethod === "https_basic") {
      if (!v.username || !v.password) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "https_basic exige username e password" });
      }
      if (v.secret !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "https_basic não usa campo secret" });
      }
      return;
    }
    if (!v.secret) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "secret obrigatório" });
    }
  });

function payloadDaCriacao(input: z.infer<typeof criacao>): SecretPayload {
  if (input.authMethod === "https_basic") {
    return { username: input.username!, password: input.password! };
  }
  return input.secret!;
}

/** FR-024: a projeção da listagem é a definição do que existe para ler. */
const CAMPOS_EXPOSTOS = `c.id, c.alias, c.auth_method, u.login as owner_login,
  c.vault_version, c.created_at, c.rotated_at, c.revoked_at, c.status,
  c.operational_unit_id`;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "credential.read");
    if (negado) return negado;

    // Sem `vault_path` na projeção: ele não é segredo, mas também não é
    // informação que a interface precise — e cada campo a menos na resposta é
    // um lugar a menos onde algo pode vazar depois.
    const rows = await tx.unsafe(
      `select ${CAMPOS_EXPOSTOS}
         from credential c join app_user u on u.id = c.owner_user_id
        order by c.alias`,
    );
    return NextResponse.json({ credentials: rows }, { headers: NO_STORE });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "credential.create");
    if (negado) return negado;

    const parsed = criacao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const input = parsed.data;
    const payload = payloadDaCriacao(input);

    try {
      assertSecretShape(input.authMethod, payload);
    } catch (err) {
      if (err instanceof InvalidSecretError) throw new DomainError(400, "segredo_invalido");
      throw err;
    }

    const ownerId = input.ownerUserId ?? ctx.userId;
    const path = credentialPath(ctx.orgId, ctx.environmentId, input.alias);

    // Apelido único por ambiente: conferir antes evita escrever no cofre um
    // segredo que a gravação seguinte recusaria, deixando órfão.
    const [existente] = await tx<{ id: string }[]>`
      select id from credential where environment_id = ${ctx.environmentId}
        and alias = ${input.alias}`;
    if (existente) throw new DomainError(409, "conflito");

    const vault = getVault();
    let ref;
    try {
      ref = await vault.write(path, input.authMethod, payload);
    } catch (err) {
      if (err instanceof VaultError) throw new DomainError(502, "cofre_indisponivel");
      throw err;
    }

    const [criada] = await tx<{ id: string; created_at: Date }[]>`
      insert into credential
        (org_id, environment_id, operational_unit_id, alias, auth_method,
         vault_path, vault_version, owner_user_id)
      values (${ctx.orgId}, ${ctx.environmentId}, ${input.operationalUnitId},
              ${input.alias}, ${input.authMethod}, ${ref.path}, ${ref.version}, ${ownerId})
      returning id, created_at`;
    if (!criada) throw new DomainError(409, "conflito");

    await recordAudit(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "credential.create",
        outcome: "sucesso",
        actorId: ctx.userId,
        targetType: "credential",
        targetId: criada.id,
        params: {
          credential_id: criada.id,
          alias: input.alias,
          auth_method: input.authMethod,
          owner_user_id: ownerId,
        },
        correlationId: ctx.correlationId,
      },
    );

    // FR-024: a resposta da criação já é só metadado. Não há campo de segredo
    // a omitir aqui — não existe nenhum a devolver.
    return NextResponse.json(
      {
        id: criada.id,
        alias: input.alias,
        auth_method: input.authMethod,
        vault_version: ref.version,
        status: "ativa",
        created_at: criada.created_at,
      },
      { status: 201, headers: NO_STORE },
    );
  });
}
