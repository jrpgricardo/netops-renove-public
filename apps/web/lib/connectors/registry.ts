import type postgres from "postgres";
import { z } from "zod";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";

/**
 * T322 · Registro de conectores (FR-027, ADR-0017).
 *
 * **O endereço é validado ANTES de chegar ao banco, e o banco valida de novo.**
 * A duplicação é deliberada: a restrição em `connector` (0021) é a garantia, e
 * vale para script administrativo e migração futura; a validação aqui existe
 * para que o operador receba um motivo legível em vez de uma violação de
 * restrição — que diz que algo deu errado sem dizer o quê.
 *
 * **A mensagem descreve a REGRA, nunca o valor recebido.** Um endereço com
 * credencial embutida ecoado de volta na mensagem de erro colocaria o segredo
 * na resposta HTTP, no log de acesso e no relato do chamado — três lugares onde
 * ele nunca deveria estar, e todos fora do cofre.
 */

export const TIPOS = ["nautobot", "oxidized"] as const;
export type TipoConector = (typeof TIPOS)[number];

export type Conector = {
  id: string;
  kind: TipoConector;
  baseUrl: string;
  credentialId: string;
  status: "ativo" | "arquivado";
  /** `null` significa HERDA do ambiente (0023). Nunca "sem limite". */
  timeoutMs: number | null;
  consecutiveFailures: number;
  lastCheckAt: Date | null;
  lastState: string | null;
};

export type MotivoRecusa =
  | "esquema_nao_https"
  | "credencial_embutida"
  | "token_na_query"
  | "url_malformada"
  | "host_ausente";

export class ConectorInvalidoError extends Error {
  constructor(readonly motivo: MotivoRecusa) {
    super(motivo);
    this.name = "ConectorInvalidoError";
  }
}

/** Parâmetros de autenticação que não podem viajar na query (FR-027). */
const PARAMETROS_DE_SEGREDO = /^(token|api_?key|password|secret|access_token)$/i;

/**
 * Valida o endereço. Devolve o motivo, **sem devolver o endereço**.
 *
 * A ordem importa: `URL` já rejeita boa parte do lixo, e checar credencial
 * embutida antes de saber que a URL é analisável exigiria fatiar string à mão —
 * que é onde nascem as brechas de quem esquece um caso.
 */
export function validarEndereco(baseUrl: string): void {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ConectorInvalidoError("url_malformada");
  }

  if (url.protocol !== "https:") throw new ConectorInvalidoError("esquema_nao_https");
  if (!url.hostname) throw new ConectorInvalidoError("host_ausente");

  // `username`/`password` do WHATWG URL: cobre `https://u:s@host/` e também
  // `https://u@host/`, que já entrega o nome de usuário a quem observa.
  if (url.username !== "" || url.password !== "") {
    throw new ConectorInvalidoError("credencial_embutida");
  }

  for (const [chave] of url.searchParams) {
    if (PARAMETROS_DE_SEGREDO.test(chave)) throw new ConectorInvalidoError("token_na_query");
  }
}

/**
 * O HOST, para a trilha. A lista de permissão declara `host` e não `base_url`,
 * e a escolha é deliberada: o host identifica o conector, enquanto caminho e
 * query podem carregar informação que ninguém pretendeu registrar.
 *
 * A primeira versão deste arquivo passava `base_url`, e a máscara o descartava
 * em silêncio — o comportamento certo da lista de permissão (esquecer de
 * declarar omite, nunca vaza), e um evento mais pobre do que devia. O teste de
 * integração é quem mostrou.
 */
function hostDe(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return "";
  }
}

export const entradaDeConector = z.object({
  kind: z.enum(TIPOS),
  baseUrl: z.string().min(8).max(2048),
  credentialId: z.string().uuid(),
  // Opcional: omitir herda o padrão do ambiente (FR-046). Não há default aqui,
  // e a ausência dele é a diferença entre herdar e fixar 5000 para sempre.
  timeoutMs: z.number().int().min(500).max(30_000).optional(),
});
export type EntradaDeConector = z.infer<typeof entradaDeConector>;

function mapear(linha: Record<string, unknown>): Conector {
  return {
    id: String(linha.id),
    kind: linha.kind as TipoConector,
    baseUrl: String(linha.base_url),
    credentialId: String(linha.credential_id),
    status: linha.status as "ativo" | "arquivado",
    timeoutMs: linha.timeout_ms === null ? null : Number(linha.timeout_ms),
    consecutiveFailures: Number(linha.consecutive_failures),
    lastCheckAt: (linha.last_check_at as Date | null) ?? null,
    lastState: (linha.last_state as string | null) ?? null,
  };
}

/**
 * Registra o conector e a operação na MESMA transação (FR-047 do 1A).
 *
 * A credencial de outro ambiente é recusada pela chave estrangeira composta, e
 * não por um `where` daqui: um filtro esquecido devolveria conjunto vazio, mas
 * um `insert` sem a restrição gravaria a associação errada em silêncio.
 */
export async function registrarConector(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: EntradaDeConector,
): Promise<Conector> {
  validarEndereco(entrada.baseUrl);

  const [linha] = await tx<Record<string, unknown>[]>`
    insert into connector
      (org_id, environment_id, kind, base_url, credential_id, timeout_ms)
    values (${escopo.orgId}, ${escopo.environmentId}, ${entrada.kind},
            ${entrada.baseUrl}, ${entrada.credentialId}, ${entrada.timeoutMs ?? null})
    returning *`;

  const conector = mapear(linha!);
  await recordAudit(tx, escopo, {
    action: "connector.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "connector",
    targetId: conector.id,
    params: {
      connector_id: conector.id,
      kind: conector.kind,
      host: hostDe(conector.baseUrl),
      credential_id: conector.credentialId,
    },
    correlationId,
  });
  return conector;
}

export async function atualizarConector(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  entrada: {
    baseUrl?: string | undefined;
    credentialId?: string | undefined;
    timeoutMs?: number | undefined;
  },
): Promise<Conector | null> {
  if (entrada.baseUrl !== undefined) validarEndereco(entrada.baseUrl);

  const [linha] = await tx<Record<string, unknown>[]>`
    update connector set
      base_url      = coalesce(${entrada.baseUrl ?? null}, base_url),
      credential_id = coalesce(${entrada.credentialId ?? null}::uuid, credential_id),
      timeout_ms    = coalesce(${entrada.timeoutMs ?? null}::integer, timeout_ms),
      updated_at    = now()
    where id = ${id} and status = 'ativo'
    returning *`;

  if (!linha) return null;
  const conector = mapear(linha);
  await recordAudit(tx, escopo, {
    action: "connector.update",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "connector",
    targetId: conector.id,
    params: {
      connector_id: conector.id,
      kind: conector.kind,
      host: hostDe(conector.baseUrl),
      credential_id: conector.credentialId,
      // Quais campos mudaram — sem os valores anteriores, que não acrescentam
      // à investigação e só ampliam o que a trilha guarda.
      field: Object.keys(entrada).join(","),
    },
    correlationId,
  });
  return conector;
}

/**
 * Arquiva. **Não apaga**: o histórico de verificações continua apontando para um
 * registro que existe, e uma verificação em andamento quando o conector sai
 * conclui e é gravada como referente a ele (edge case da spec).
 */
export async function arquivarConector(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
): Promise<boolean> {
  const [linha] = await tx<{ id: string; kind: string; base_url: string }[]>`
    update connector set status = 'arquivado', updated_at = now()
    where id = ${id} and status = 'ativo'
    returning id, kind, base_url`;

  if (!linha) return false;
  await recordAudit(tx, escopo, {
    action: "connector.archive",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "connector",
    targetId: linha.id,
    params: { connector_id: linha.id, kind: linha.kind, host: hostDe(linha.base_url) },
    correlationId,
  });
  return true;
}

/**
 * Lista os conectores do par ativo. **Sem `where` de escopo**: quem impõe é a
 * RLS, e um filtro aqui esconderia o dia em que a política parasse de valer.
 */
export async function listarConectores(
  tx: postgres.TransactionSql,
  incluirArquivados = false,
): Promise<Conector[]> {
  const linhas = await tx<Record<string, unknown>[]>`
    select * from connector
     where ${incluirArquivados ? tx`true` : tx`status = 'ativo'`}
     order by kind, base_url`;
  return linhas.map(mapear);
}

export async function buscarConector(
  tx: postgres.TransactionSql,
  id: string,
): Promise<Conector | null> {
  const [linha] = await tx<Record<string, unknown>[]>`
    select * from connector where id = ${id}`;
  return linha ? mapear(linha) : null;
}

/**
 * O tempo limite EFETIVO: o do conector quando ele declara um, o do ambiente
 * quando não declara (FR-046, 0023).
 *
 * Resolvido no banco e não na aplicação porque o `coalesce` precisa do valor do
 * ambiente, e buscá-lo em segunda consulta abriria a janela em que alguém muda
 * o padrão entre as duas — a verificação usaria um número que nunca existiu.
 */
export async function timeoutEfetivo(
  tx: postgres.TransactionSql,
  connectorId: string,
): Promise<number | null> {
  const [linha] = await tx<{ ms: number }[]>`
    select coalesce(c.timeout_ms, e.connector_timeout_ms) as ms
      from connector c
      join environment e on e.id = c.environment_id
     where c.id = ${connectorId}`;
  return linha ? Number(linha.ms) : null;
}

/** Histórico recente, para a tela e para o diagnóstico. */
export async function historicoDeVerificacoes(
  tx: postgres.TransactionSql,
  connectorId: string,
  limite = 20,
): Promise<
  { id: string; state: string; checkedAt: Date; durationMs: number; sanitizedError: string | null }[]
> {
  const linhas = await tx<Record<string, unknown>[]>`
    select id, state, checked_at, duration_ms, sanitized_error
      from connector_check
     where connector_id = ${connectorId}
     order by checked_at desc
     limit ${limite}`;
  return linhas.map((l) => ({
    id: String(l.id),
    state: String(l.state),
    checkedAt: l.checked_at as Date,
    durationMs: Number(l.duration_ms),
    sanitizedError: (l.sanitized_error as string | null) ?? null,
  }));
}
