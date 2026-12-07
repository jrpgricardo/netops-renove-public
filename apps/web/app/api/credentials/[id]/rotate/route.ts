import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { VaultError } from "@/lib/vault/client.js";
import { getVault } from "@/lib/vault/provider.js";
import {
  assertSecretShape,
  InvalidSecretError,
  type AuthMethod,
  type SecretPayload,
} from "@/lib/vault/methods.js";
import { invalidarVereditoPorCredencial } from "@/lib/devices/registry.js";

/**
 * T056 · Rotação (FR-025).
 *
 * A referência do cofre NÃO muda: o mesmo `vault_path` recebe uma versão nova,
 * e a plataforma só atualiza o número. Trocar o caminho a cada rotação
 * quebraria todo vínculo já feito e transformaria uma operação de higiene em
 * migração.
 *
 * Rotacionar é também o único caminho para mudar um segredo (SR-007): não há
 * leitura, então não existe "ver o atual e ajustar". Escreve-se um novo.
 *
 * A auditoria registra as versões — de onde veio, para onde foi — e nunca o
 * segredo, nem o antigo nem o novo.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

const rotacao = z
  .object({
    secret: z.string().min(1).optional(),
    username: z.string().min(1).max(128).optional(),
    password: z.string().min(1).optional(),
  })
  .superRefine((v, ctx) => {
    const temBasic = v.username !== undefined || v.password !== undefined;
    if (temBasic) {
      if (!v.username || !v.password) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "https_basic exige username e password" });
      }
      return;
    }
    if (!v.secret) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "secret obrigatório" });
    }
  });

function payloadDaRotacao(authMethod: AuthMethod, body: z.infer<typeof rotacao>): SecretPayload {
  if (authMethod === "https_basic") {
    if (!body.username || !body.password) throw new DomainError(400, "requisicao_malformada");
    return { username: body.username, password: body.password };
  }
  if (!body.secret) throw new DomainError(400, "requisicao_malformada");
  return body.secret;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "credential.rotate");
    if (negado) return negado;

    const parsed = rotacao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    // A RLS já restringe ao par ativo: uma credencial de outro escopo
    // simplesmente não aparece, e a resposta é a mesma de inexistente.
    const [cred] = await tx<
      { id: string; alias: string; auth_method: AuthMethod; vault_path: string; vault_version: number; status: string }[]
    >`select id, alias, auth_method, vault_path, vault_version, status
        from credential where id = ${id}`;
    if (!cred) throw new DomainError(404, "nao_encontrado");
    if (cred.status !== "ativa") throw new DomainError(409, "credencial_revogada");

    let payload: SecretPayload;
    try {
      payload = payloadDaRotacao(cred.auth_method, parsed.data);
      assertSecretShape(cred.auth_method, payload);
    } catch (err) {
      if (err instanceof DomainError) throw err;
      if (err instanceof InvalidSecretError) throw new DomainError(400, "segredo_invalido");
      throw err;
    }

    const vault = getVault();
    let ref;
    try {
      ref = await vault.rotate(cred.vault_path, cred.auth_method, payload);
    } catch (err) {
      if (err instanceof VaultError) throw new DomainError(502, "cofre_indisponivel");
      throw err;
    }

    await tx`
      update credential set vault_version = ${ref.version}, rotated_at = now()
       where id = ${id}`;

    await invalidarVereditoPorCredencial(tx, id);

    await recordAudit(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "credential.rotate",
        outcome: "sucesso",
        actorId: ctx.userId,
        targetType: "credential",
        targetId: id,
        params: {
          credential_id: id,
          from_version: cred.vault_version,
          to_version: ref.version,
        },
        correlationId: ctx.correlationId,
      },
    );

    return NextResponse.json(
      { id, vault_version: ref.version, rotated: true },
      { headers: NO_STORE },
    );
  });
}
