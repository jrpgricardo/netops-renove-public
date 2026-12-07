import { readdirSync, readFileSync } from "node:fs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { verifyServiceIdentity } from "@/lib/identity/verify.js";
import { derivarEscopo, houveDivergencia } from "@/lib/identity/scope-from-identity.js";
import { classificarLote, respostaAceita } from "@/lib/audit/ingest-dedupe.js";
import { registrarConflitos } from "@/lib/audit/integrity-conflict.js";
import { recordAudit, recordSystemAudit } from "@/lib/audit/writer.js";
import { redact } from "@/lib/audit/redact.js";
import { identidadeDoSocket } from "@/lib/identity/mtls-context.js";
import { verificarClaim, lerChavesPublicas } from "@/lib/identity/claim-verify.js";

/**
 * T146 · Ingestão de eventos originados no worker (FR-019, FR-020, SR-005).
 *
 * **NÃO é rota de usuário**: não aceita cookie de sessão. A autenticação é o
 * canal mTLS mais a identidade de serviço, que a APLICAÇÃO verifica contra
 * `service_identity` — o worker não acessa o banco (ADR-0010), então a
 * verificação acontece aqui, na origem do dado.
 *
 * A IDENTIDADE VEM DO SOCKET TLS, NUNCA DE CABEÇALHO. Um cabeçalho é forjável
 * por quem alcança a porta; o certificado apresentado no handshake não é. Ler a
 * identidade de `x-client-dn` transformaria a fronteira em decoração — bastaria
 * um cabeçalho para virar qualquer worker.
 *
 * O ESCOPO VEM DA CLAIM, NUNCA DO CORPO (T216, decisão de 2026-08-30). Para
 * eventos ligados a uma operação de tenant, o worker devolve a claim que a
 * própria aplicação assinou; a ingestão valida assinatura, audiência, expiração
 * e escopo antes de gravar no par verificado. **Claim sem escopo continua
 * gerando evento de sistema** — ausência significa sistema, nunca curinga. Um
 * `org_id` no corpo permanece sendo apenas ALEGAÇÃO, e alegação divergente vira
 * evento de divergência.
 *
 * O LOTE É ATÔMICO. Evento malformado, identidade recusada ou conflito de
 * integridade: nenhum do lote é gravado. Gravar parcialmente deixaria o worker
 * sem saber o que remover da fila, e o reenvio produziria duplicatas numa trilha
 * que não permite apagar.
 */

const Evento = z.object({
  event_id: z.string().uuid(),
  payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
  payload_schema_version: z.number().int().positive(),
  action: z.string().min(1),
  outcome: z.enum(["permitido", "negado", "sucesso", "falha"]),
  occurred_at: z.string().datetime({ offset: true }),
  correlation_id: z.string().min(1),
  claimed_org_id: z.string().nullish(),
  claimed_environment_id: z.string().nullish(),
  target_type: z.string().nullish(),
  target_id: z.string().nullish(),
  params_masked: z.record(z.unknown()).optional(),
});

const Lote = z.object({ events: z.array(Evento).min(1).max(500) });

const semCache = { "Cache-Control": "no-store" } as const;

/** Cabeçalho que transporta a claim. O mesmo nome do contrato probe-v2. */
const CABECALHO_CLAIM = "x-service-claim";

/**
 * Verifica a claim apresentada, quando houver.
 *
 * Ausência de claim NÃO é erro: o worker registra recusas que não pertencem a
 * tenant nenhum, e para essas não existe escopo a verificar. O que é erro é
 * apresentar uma claim que não se sustenta — aí a requisição para, porque
 * aceitar mesmo assim seria tratar uma credencial inválida como se fosse
 * ausência de credencial.
 */
function escopoDaClaim(request: Request):
  | { ok: true; escopo: { orgId: string; environmentId: string } | null; sujeito: string | null }
  | { ok: false; motivo: string } {
  const token = request.headers.get(CABECALHO_CLAIM);
  if (!token) return { ok: true, escopo: null, sujeito: null };

  const dir = process.env.CLAIM_KEYS_DIR;
  const audiencia = process.env.CLAIM_AUDIENCE;
  if (!dir || !audiencia) {
    // Sem material de verificação, a claim NÃO é aceita por omissão. Deixar
    // passar transformaria uma instalação mal configurada numa que confia em
    // qualquer token.
    return { ok: false, motivo: "verificacao_indisponivel" };
  }

  const chaves = lerChavesPublicas(dir, readdirSync, (c) => readFileSync(c, "utf8"));
  const r = verificarClaim(token, chaves, audiencia);
  if (!r.ok) return { ok: false, motivo: r.motivo };

  return { ok: true, escopo: r.claim.escopo, sujeito: r.claim.sujeito };
}
const erro = (codigo: string, status: number) =>
  NextResponse.json({ error: codigo }, { status, headers: semCache });

export async function POST(request: Request): Promise<NextResponse> {
  // 1. Identidade do SOCKET. Ausente significa que o canal não é mTLS — e a
  //    rota não existe fora dele.
  const apresentado = identidadeDoSocket(request);
  if (!apresentado) return erro("canal_nao_autenticado", 401);

  const bruto: unknown = await request.json().catch(() => null);
  const analise = Lote.safeParse(bruto);
  // 422 antes de tocar o banco: um lote malformado não merece transação.
  if (!analise.success) return erro("evento_malformado", 422);
  const { events } = analise.data;

  return sql.begin(async (tx) => {
    // 2. Identidade verificada contra `service_identity`, pela APLICAÇÃO.
    const identidade = await verifyServiceIdentity(tx, apresentado, "audit.ingest");
    if (!identidade.ok) {
      // A recusa é evento de segurança e precisa SOBREVIVER à resposta. Como
      // não há transação de operação para reverter, ela é gravada aqui mesmo,
      // em escopo de sistema.
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: events[0]!.correlation_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: identidade.reason,
        },
      });
      return erro(identidade.reason === "acao_nao_autorizada" ? "nao_autorizado" : "identidade_recusada",
                  identidade.reason === "acao_nao_autorizada" ? 403 : 401);
    }

    // 3. Escopo VERIFICADO, quando a claim o traz.
    const daClaim = escopoDaClaim(request);
    if (!daClaim.ok) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: events[0]!.correlation_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: daClaim.motivo,
        },
      });
      return erro("claim_invalida", 401);
    }

    // A claim tem de pertencer à MESMA identidade que o socket provou. Aceitar
    // a claim de outro serviço deixaria um worker legítimo gravar no escopo de
    // outro — o canal provaria uma coisa e o escopo diria outra.
    if (daClaim.sujeito !== null && daClaim.sujeito !== identidade.name) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: events[0]!.correlation_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: "sujeito_divergente",
        },
      });
      return erro("claim_invalida", 401);
    }

    // T218 · O escopo da claim tem de EXISTIR.
    //
    // A claim é assinada pela própria aplicação, então o par que ela nomeia foi
    // legítimo quando foi emitido. Ele pode ter deixado de existir desde então —
    // organização removida, ambiente arquivado — e aí a gravação esbarra na
    // chave estrangeira de `audit_log.org_id`. A integridade se sustenta, mas o
    // worker recebe `500` onde deveria receber recusa classificada, e erro
    // interno esconde a causa de quem precisa agir. É o mesmo raciocínio de
    // FR-034, aplicado à ingestão.
    //
    // A checagem é por REQUISIÇÃO, e não por evento: o escopo vem da claim, que
    // é uma só para o lote inteiro.
    if (daClaim.escopo !== null) {
      // O escopo precisa estar fixado ANTES da consulta: `organization` e
      // `environment` estão sob RLS pelo par, e sem isso a consulta devolveria
      // vazio mesmo para um par que existe — recusaria o legítimo pelo motivo
      // errado.
      await tx`select set_config('app.current_org', ${daClaim.escopo.orgId}, true),
                      set_config('app.current_env', ${daClaim.escopo.environmentId}, true)`;
      const [par] = await tx<{ existe: boolean }[]>`
        select true as existe
          from environment e
          join organization o on o.id = e.org_id
         where e.id = ${daClaim.escopo.environmentId}
           and e.org_id = ${daClaim.escopo.orgId}`;

      if (!par) {
        await recordSystemAudit(tx, {
          action: "worker.identity_rejected",
          outcome: "negado",
          actorId: null,
          correlationId: events[0]!.correlation_id,
          params: {
            subject_dn: apresentado.subjectDn,
            fingerprint_sha256: apresentado.fingerprintSha256,
            reason: "escopo_inexistente",
          },
        });
        // 422 e não 401: a credencial vale, o que não vale é o par que ela
        // nomeia. Devolver 401 mandaria o operador investigar a identidade.
        return erro("escopo_inexistente", 422);
      }
    }

    // 4. Reenvio ou conflito? A classificação decide, e o conflito para o lote.
    const classificacao = await classificarLote(tx, events);

    if (classificacao.conflitos.length > 0) {
      // O evento de segurança é gravado ANTES de responder, na mesma transação:
      // um conflito que não deixa registro é uma adulteração que ninguém vê.
      await registrarConflitos(
        tx, identidade.name, classificacao.conflitos, events[0]!.correlation_id,
      );
      return NextResponse.json(
        { error: "conflito_integridade", conflicts: classificacao.conflitos },
        { status: 409, headers: semCache },
      );
    }

    // 5. Gravação. O escopo vem da VERIFICAÇÃO, nunca da alegação.
    for (const evento of classificacao.novos) {
      const escopo = derivarEscopo(identidade, daClaim.escopo, {
        claimedOrgId: evento.claimed_org_id ?? null,
        claimedEnvironmentId: evento.claimed_environment_id ?? null,
      });

      if (houveDivergencia(escopo)) {
        // A divergência é sinal: alguém tentou plantar registro noutro par.
        await recordSystemAudit(tx, {
          action: "audit.scope_mismatch",
          outcome: "negado",
          actorId: null,
          correlationId: evento.correlation_id,
          params: {
            service_identity: identidade.name,
            claimed_org_id: escopo.divergencia?.claimedOrgId ?? null,
            claimed_environment_id: escopo.divergencia?.claimedEnvironmentId ?? null,
            event_id: evento.event_id,
          },
        });
      }

      // Escopo FIXADO na transação antes de gravar no par verificado.
      //
      // `audit_log` está sob RLS, e o `WITH CHECK` exige `org_id =
      // current_org()`. Esta rota não tem sessão de usuário — a identidade é de
      // serviço —, então nada fixou o escopo antes. Sem isto, o evento de
      // tenant é recusado pela política e o worker recebe 500 por uma gravação
      // que estava correta.
      //
      // `set_config(..., true)` é LOCAL: vale só nesta transação e não vaza
      // para a requisição seguinte da mesma conexão do pool.
      if (escopo.orgId !== null && escopo.environmentId !== null) {
        await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                        set_config('app.current_env', ${escopo.environmentId}, true)`;
      }

      // A lista de permissão é aplicada DE NOVO aqui: aceitar o que o remetente
      // chama de "já redigido" seria confiar na origem para uma garantia que
      // existe justamente porque a origem pode estar comprometida (FR-016).
      const permitidos = redact(evento.action, evento.params_masked ?? {});

      await tx`
        insert into audit_log
          (org_id, environment_id, actor_id, action, target_type, target_id,
           outcome, params_masked, correlation_id, retention_until,
           event_id, payload_hash, payload_schema_version)
        values
          (${escopo.orgId}, ${escopo.environmentId}, null,
           ${evento.action}, ${evento.target_type ?? null}, ${evento.target_id ?? null},
           ${evento.outcome}, ${tx.json(permitidos)}, ${evento.correlation_id},
           now() + interval '90 days',
           ${evento.event_id}, ${evento.payload_hash}, ${String(evento.payload_schema_version)})`;
    }

    return NextResponse.json(respostaAceita(classificacao), { status: 202, headers: semCache });
  });
}

// A rota não tem GET, PUT nem DELETE: a trilha é somente-adição, e um verbo de
// alteração aqui contradiria FR-014 mesmo que ninguém o chamasse.
void recordAudit;
