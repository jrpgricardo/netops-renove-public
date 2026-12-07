import type postgres from "postgres";
import type { Scope } from "@/lib/scope/context.js";
import { withScope } from "@/lib/scope/context.js";
import type { Ator } from "./types.js";
import type { EmissorDeClaim } from "./validate.js";

/** Uma passagem a cada 15 min. A série diária do sparkline nasce daí. */
export const INTERVALO_COLETA_NAPALM_MS = 15 * 60 * 1000;

type Alvo = {
  org_id: string;
  environment_id: string;
  device_id: string;
  actor_id: string;
};

type Coletor = (
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  emitir: EmissorDeClaim,
  timeoutMs: number,
) => Promise<unknown>;

/**
 * Fatos, interfaces e vizinhos de cada dispositivo com plataforma NAPALM.
 * Falha de um equipamento não interrompe os outros. O resultado fica na
 * tabela da coleta, não neste retorno.
 */
export async function executarColetaNapalm(
  tx: postgres.TransactionSql,
  deps?: {
    sql?: postgres.Sql;
    coletarFatos?: Coletor;
    coletarInterfaces?: Coletor;
    coletarVizinhos?: Coletor;
    timeoutMs?: number;
  },
): Promise<void> {
  const linhas = await tx<Alvo[]>`
    select org_id, environment_id, device_id, actor_id
      from listar_alvos_coleta_napalm()`;
  if (linhas.length === 0) return;

  const sql = deps?.sql ?? (await import("../db/client.js")).sql;
  const { resolvePrincipal } = await import("../rbac/principal.js");
  const { coletarFatosNapalm, coletarInterfacesNapalm } = await import("./napalm-facts.js");
  const { coletarVizinhosNapalm } = await import("./napalm-coleta.js");
  const { clienteFatosNapalm, clienteInterfacesNapalm, clienteVizinhosNapalm } = await import(
    "./worker-client.js"
  );
  const { emitirClaim } = await import("../identity/claim.js");
  const { transitFromEnv } = await import("../identity/transit.js");
  const { uuidV7 } = await import("../audit/uuid7.js");
  const timeoutMs = deps?.timeoutMs ?? 20_000;
  const audiencia = process.env.CLAIM_AUDIENCE ?? "";
  if (!audiencia) return;

  for (const linha of linhas) {
    const escopo: Scope = { orgId: linha.org_id, environmentId: linha.environment_id };
    try {
      const principal = await withScope(sql, escopo, (txEscopo) =>
        resolvePrincipal(txEscopo, linha.actor_id, linha.org_id, linha.environment_id),
      );
      if (!principal.ok) continue;
      const ator: Ator = {
        userId: linha.actor_id,
        principal: { role: principal.role, unitRestriction: principal.unitRestriction },
      };
      const correlationId = uuidV7();
      const emitir: EmissorDeClaim = (pedido) =>
        emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["device.validate"],
          },
          {
            audiencia,
            correlationId: pedido.correlationId,
            escopo: { orgId: pedido.escopo.orgId, environmentId: pedido.escopo.environmentId },
            deviceId: pedido.deviceId,
            credentialVersion: pedido.credentialVersion,
            jti: pedido.jti,
          },
        );
      const chamar = deps?.coletarFatos
        ? deps.coletarFatos(sql, escopo, ator, correlationId, linha.device_id, emitir, timeoutMs)
        : coletarFatosNapalm(
            sql, escopo, ator, correlationId, linha.device_id, emitir, clienteFatosNapalm, timeoutMs,
          );
      await chamar;
      if (deps?.coletarInterfaces) {
        await deps.coletarInterfaces(sql, escopo, ator, correlationId, linha.device_id, emitir, timeoutMs);
      } else {
        await coletarInterfacesNapalm(
          sql, escopo, ator, correlationId, linha.device_id, emitir, clienteInterfacesNapalm, timeoutMs,
        );
      }
      if (deps?.coletarVizinhos) {
        await deps.coletarVizinhos(sql, escopo, ator, correlationId, linha.device_id, emitir, timeoutMs);
      } else {
        await coletarVizinhosNapalm(
          sql, escopo, ator, correlationId, linha.device_id, emitir, clienteVizinhosNapalm, timeoutMs,
        );
      }
    } catch {
      // O equipamento seguinte ainda é coletado. A falha deste fica na tabela
      // quando a ponte chegou a persistir; uma exceção de canal não apaga o ciclo.
    }
  }
}
