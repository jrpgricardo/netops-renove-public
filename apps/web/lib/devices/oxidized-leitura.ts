import type postgres from "postgres";
import { resolverSegredoParaLeituraOxidized } from "@/lib/connectors/secret-bridge.js";
import type { Ator } from "@/lib/connectors/types.js";
import {
  clienteLeituraOxidized,
  type ClienteLeituraOxidized,
  type LeituraOxidized,
} from "@/lib/connectors/oxidized-client.js";
import type { EmissorDeClaim } from "@/lib/connectors/check.js";
import { CanalDoWorkerError } from "@/lib/connectors/worker-client.js";
import type { Scope } from "@/lib/scope/context.js";
import { classificarDiff } from "./oxidized-classificacao.js";
import { linhasDeDiff, reforcarMascara } from "./oxidized-mascara.js";
import { buscarVinculo } from "./oxidized-vinculo.js";

const OID = /^[0-9a-f]{7,64}$/i;

export async function lerOxidizedDoDispositivo(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  oidA: string | null,
  oidB: string | null,
  oidView: string | null,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteLeituraOxidized = clienteLeituraOxidized,
): Promise<LeituraOxidized | { recusado: true; motivo: string }> {
  if (oidView !== null) {
    if (oidA !== null || oidB !== null || !OID.test(oidView)) {
      return { recusado: true, motivo: "versao_invalida" };
    }
  } else if (
    (oidA === null) !== (oidB === null)
    || (oidA !== null && (!OID.test(oidA) || !OID.test(oidB ?? "")))
  ) {
    return { recusado: true, motivo: "versao_invalida" };
  }

  const preparo = await sql.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
    await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
    const vinculo = await buscarVinculo(tx, deviceId);
    if (!vinculo) return { recusado: true as const, motivo: "vinculo_ausente" };
    const segredo = await resolverSegredoParaLeituraOxidized(
      tx,
      escopo,
      ator,
      correlationId,
      vinculo.connectorId,
    );
    if (!segredo.ok) return { recusado: true as const, motivo: segredo.motivo };
    return { recusado: false as const, vinculo, alvo: segredo.alvo };
  });
  if (preparo.recusado) return preparo;

  try {
    const claim = await emitirClaim({ escopo, correlationId });
    const leitura = await cliente({
      claim,
      baseUrl: preparo.alvo.baseUrl,
      segredo: preparo.alvo.segredo,
      timeoutMs: preparo.alvo.timeoutMs,
      nodeName: preparo.vinculo.nodeName,
      nodeGroup: preparo.vinculo.nodeGroup,
      oidA,
      oidB,
      oidView,
    });
    const added = reforcarMascara(leitura.added);
    const removed = reforcarMascara(leitura.removed);
    const lines = reforcarMascara(leitura.lines ?? []);
    const addedPublico = linhasDeDiff(added.linhas);
    const removedPublico = linhasDeDiff(removed.linhas);
    const linesPublico = linhasDeDiff(lines.linhas);
    const base = {
      ...leitura,
      added: addedPublico,
      removed: removedPublico,
      lines: linesPublico,
      maskingIncomplete:
        leitura.maskingIncomplete
        || added.incompleto
        || removed.incompleto
        || lines.incompleto,
    };
    if (oidView) return base;
    return { ...base, classification: classificarDiff(addedPublico, removedPublico) };
  } catch (erro) {
    if (erro instanceof CanalDoWorkerError) {
      return {
        state: "indisponivel",
        status: null,
        time: null,
        history: "indisponivel",
        versions: [],
        added: [],
        removed: [],
        lines: [],
        maskingIncomplete: false,
        sanitizedError: "conector_indisponivel",
      };
    }
    throw erro;
  }
}
