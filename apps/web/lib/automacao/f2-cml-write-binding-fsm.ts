/**
 * FSM offline do binding WRITE CML (SC-CML-IOSXE-W).
 * Pura: sem banco, sem cofre, sem controller. O wrapper SQL só aplica esta decisão.
 *
 * Repouso é RO. WRITE persistente é recusado. WRITE temporário só existe
 * depois de sessão válida, correlation e uma transição por propósito.
 */

export const CML_BINDING_STATES = [
  "nenhum",
  "write_temporario",
  "ro_restaurada",
  "inconsistente_bloqueado",
] as const;

export type CmlBindingState = (typeof CML_BINDING_STATES)[number];

export type CmlBindingPurpose = "execute" | "rollback";

export type PosturaAliasCml = "ro" | "write" | "outro" | "ausente";

export type SessaoBindCml = {
  status: "ativa" | "revogada";
  starts_at: Date;
  ends_at: Date;
  device_id: string | null;
  binding_state: CmlBindingState;
  binding_correlation_id: string | null;
  execute_binding_consumed: boolean;
  rollback_binding_consumed: boolean;
};

export type DecisaoBindCml =
  | { ok: true }
  | { ok: false; status: number; code: string };

const CORRELATION_OK = /^[A-Za-z0-9._-]{1,64}$/;

export function correlationCmlValida(correlationId: string): boolean {
  return CORRELATION_OK.test(correlationId);
}

export function decidirBindCml(input: {
  agora: Date;
  deviceId: string;
  correlationId: string;
  purpose: CmlBindingPurpose;
  alias: PosturaAliasCml;
  sessao: SessaoBindCml | null;
}): DecisaoBindCml {
  if (!correlationCmlValida(input.correlationId)) {
    return { ok: false, status: 400, code: "cml_write_correlation_obrigatoria" };
  }
  if (input.alias === "write") {
    return { ok: false, status: 409, code: "cml_write_persistente_proibido" };
  }
  if (input.alias === "ausente") {
    return { ok: false, status: 422, code: "device_sem_credencial" };
  }
  if (input.alias === "outro") {
    return { ok: false, status: 422, code: "device_credencial_nao_e_ro" };
  }

  const sessao = input.sessao;
  if (!sessao) {
    return { ok: false, status: 409, code: "f2_cml_iosxe_sessao_obrigatoria" };
  }
  if (!sessao.device_id || sessao.device_id !== input.deviceId) {
    return { ok: false, status: 409, code: "cml_write_device_divergente" };
  }
  if (sessao.status === "revogada") {
    return { ok: false, status: 409, code: "cml_sessao_revogada" };
  }
  const inicio = sessao.starts_at.getTime();
  const fim = sessao.ends_at.getTime();
  const agora = input.agora.getTime();
  if (!Number.isFinite(inicio) || !Number.isFinite(fim) || !(fim > agora) || !(inicio <= agora)) {
    return { ok: false, status: 409, code: "f2_cml_iosxe_sessao_expirada" };
  }
  if (sessao.binding_state === "inconsistente_bloqueado") {
    return { ok: false, status: 409, code: "cml_write_inconsistente_bloqueado" };
  }
  if (sessao.binding_state === "write_temporario") {
    if (
      sessao.binding_correlation_id
      && sessao.binding_correlation_id !== input.correlationId
    ) {
      return { ok: false, status: 409, code: "cml_write_correlation_divergente" };
    }
    return { ok: false, status: 409, code: "cml_write_ja_em_curso" };
  }
  if (input.purpose === "execute" && sessao.execute_binding_consumed) {
    return { ok: false, status: 409, code: "cml_write_transicao_ja_consumida" };
  }
  if (input.purpose === "rollback") {
    if (!sessao.execute_binding_consumed || sessao.binding_state !== "ro_restaurada") {
      return { ok: false, status: 409, code: "cml_rollback_sem_execucao" };
    }
    if (sessao.rollback_binding_consumed) {
      return { ok: false, status: 409, code: "cml_write_transicao_ja_consumida" };
    }
  }
  return { ok: true };
}

export type MundoCml = {
  alias: PosturaAliasCml;
  sessao: SessaoBindCml | null;
  estado:
    | "ro_inicial"
    | "sessao_valida"
    | "cleanup_confirmado"
    | "abortado_recuperavel"
    | "inconsistente_bloqueado"
    | "em_execucao"
    | "em_rollback"
    | CmlBindingState;
  codigo: string | null;
  /** Sucesso só com execução ok, restore RO e sem falha no caminho. */
  passou: boolean;
};

export function mundoCmlInicial(): MundoCml {
  return { alias: "ro", sessao: null, estado: "ro_inicial", codigo: null, passou: false };
}

function sessaoBase(deviceId: string, agora: Date, horas = 1): SessaoBindCml {
  return {
    status: "ativa",
    starts_at: new Date(agora.getTime() - 60_000),
    ends_at: new Date(agora.getTime() + horas * 3_600_000),
    device_id: deviceId,
    binding_state: "nenhum",
    binding_correlation_id: null,
    execute_binding_consumed: false,
    rollback_binding_consumed: false,
  };
}

export type PassoCicloCml =
  | { tipo: "abrir_sessao"; deviceId: string; expirada?: boolean; revogada?: boolean }
  | { tipo: "segunda_sessao" }
  | { tipo: "postura"; alias: PosturaAliasCml }
  | { tipo: "bind"; purpose: CmlBindingPurpose; correlationId: string; deviceId: string; agora: Date }
  | { tipo: "executar"; ok: boolean }
  | { tipo: "rollback_hw"; ok: boolean }
  | { tipo: "restaurar"; ok: boolean }
  | { tipo: "revogar" }
  | { tipo: "precheck_gravar" };

/**
 * Ciclo determinístico RO→WRITE→RO. Não abre rede nem lê cofre.
 * `precheck_gravar` é sempre recusado: o pré-check não muta o ponteiro.
 */
export function simularCicloCml(passos: readonly PassoCicloCml[]): MundoCml {
  const mundo = mundoCmlInicial();
  let sessaoAberta = false;
  let houveFalha = false;
  let execucaoOk = false;
  let rollbackAbertoSemTrabalho = false;
  const abortar = (codigo: string, estado: MundoCml["estado"]): MundoCml => {
    mundo.codigo = codigo;
    mundo.estado = estado;
    mundo.passou = false;
    return mundo;
  };
  for (const passo of passos) {
    if (passo.tipo === "precheck_gravar") {
      return abortar("cml_precheck_nao_grava_write", "abortado_recuperavel");
    }
    if (passo.tipo === "abrir_sessao") {
      if (sessaoAberta && mundo.sessao?.status === "ativa") {
        return abortar("cml_sessao_ativa_existente", "abortado_recuperavel");
      }
      const agora = new Date("2026-09-28T12:00:00Z");
      mundo.sessao = sessaoBase(passo.deviceId, agora);
      if (passo.expirada) {
        mundo.sessao.ends_at = new Date(agora.getTime() - 1000);
      }
      if (passo.revogada) mundo.sessao.status = "revogada";
      // A sessão nova não herda execução, falha nem PASS da anterior.
      execucaoOk = false;
      rollbackAbertoSemTrabalho = false;
      houveFalha = passo.revogada === true || passo.expirada === true;
      mundo.passou = false;
      sessaoAberta = true;
      mundo.estado = passo.revogada || passo.expirada ? "abortado_recuperavel" : "sessao_valida";
      mundo.codigo = null;
      continue;
    }
    if (passo.tipo === "segunda_sessao") {
      return abortar("cml_sessao_ativa_existente", "abortado_recuperavel");
    }
    if (passo.tipo === "postura") {
      mundo.alias = passo.alias;
      continue;
    }
    if (passo.tipo === "bind") {
      const decisao = decidirBindCml({
        agora: passo.agora,
        deviceId: passo.deviceId,
        correlationId: passo.correlationId,
        purpose: passo.purpose,
        alias: mundo.alias,
        sessao: mundo.sessao,
      });
      if (!decisao.ok) {
        return abortar(decisao.code, "abortado_recuperavel");
      }
      mundo.alias = "write";
      if (mundo.sessao) {
        mundo.sessao.binding_state = "write_temporario";
        mundo.sessao.binding_correlation_id = passo.correlationId;
      }
      mundo.estado = "write_temporario";
      mundo.codigo = null;
      // WRITE aberto não é o fim do ciclo. O restore anterior não certifica
      // o bind de rollback que reabre o primary.
      mundo.passou = false;
      if (passo.purpose === "rollback") rollbackAbertoSemTrabalho = true;
      continue;
    }
    if (passo.tipo === "executar" || passo.tipo === "rollback_hw") {
      if (mundo.sessao?.binding_state !== "write_temporario" || mundo.alias !== "write") {
        return abortar("cml_write_persistente_proibido", "abortado_recuperavel");
      }
      if (passo.tipo === "rollback_hw" && mundo.estado === "em_rollback") {
        // O rollback HW já concluiu. Outro rollback_hw sairia de em_rollback
        // e o restore deixaria de consumir a transição, reabrindo o bind.
        houveFalha = true;
        mundo.passou = false;
        mundo.codigo = "cml_write_transicao_ja_consumida";
        continue;
      }
      if (passo.tipo === "rollback_hw" && !rollbackAbertoSemTrabalho) {
        // O WRITE ainda é o da ida. decidirBindCml só abre rollback depois
        // do restore RO. Sem esse bind, ok aqui não pode certificar PASS
        // nem consumir rollback_binding_consumed.
        houveFalha = true;
        mundo.passou = false;
        mundo.codigo = "cml_rollback_sem_execucao";
        mundo.estado = "abortado_recuperavel";
        continue;
      }
      if (passo.tipo === "rollback_hw" && !execucaoOk) {
        // Sem ida concluída isto não é rollback. em_rollback faria o restore
        // consumir a transição e apagar cml_rollback_sem_execucao.
        houveFalha = true;
        mundo.passou = false;
        mundo.codigo = "cml_rollback_sem_execucao";
        mundo.estado = "abortado_recuperavel";
        continue;
      }
      if (passo.tipo === "executar" && mundo.estado === "em_rollback") {
        // O rollback HW já concluiu. Um executar aqui reescreveria em_execucao
        // e o restore deixaria de consumir a transição, com PASS.
        houveFalha = true;
        mundo.passou = false;
        mundo.codigo = "cml_write_transicao_ja_consumida";
        continue;
      }
      if (!passo.ok) {
        houveFalha = true;
        mundo.passou = false;
        mundo.estado = "abortado_recuperavel";
        mundo.codigo = passo.tipo === "executar" ? "execucao_falhou" : "rollback_falhou";
      } else {
        if (passo.tipo === "executar") execucaoOk = true;
        if (passo.tipo === "rollback_hw") rollbackAbertoSemTrabalho = false;
        mundo.estado = passo.tipo === "executar" ? "em_execucao" : "em_rollback";
        // Um rollback ok não apaga execucao_falhou: o restore decidiria PASS.
        if (!houveFalha) mundo.codigo = null;
      }
      continue;
    }
    if (passo.tipo === "restaurar") {
      if (!passo.ok) {
        mundo.alias = "write";
        if (mundo.sessao) mundo.sessao.binding_state = "inconsistente_bloqueado";
        return abortar("cml_write_inconsistente_bloqueado", "inconsistente_bloqueado");
      }
      const rollbackConcluiu = mundo.estado === "em_rollback" && execucaoOk;
      if (rollbackAbertoSemTrabalho) {
        houveFalha = true;
        rollbackAbertoSemTrabalho = false;
      }
      const falhouAntes =
        houveFalha
        || mundo.codigo === "execucao_falhou"
        || mundo.codigo === "rollback_falhou";
      if (!execucaoOk && mundo.alias !== "write") {
        mundo.passou = false;
        return mundo;
      }
      mundo.alias = "ro";
      if (mundo.sessao) {
        // Consumir só o trabalho que concluiu. Execução que falhou não abre
        // o rollback, e rollback sem ida ok não gasta a transição.
        if (execucaoOk) mundo.sessao.execute_binding_consumed = true;
        if (rollbackConcluiu) mundo.sessao.rollback_binding_consumed = true;
        mundo.sessao.binding_state = "ro_restaurada";
      }
      mundo.estado = "ro_restaurada";
      mundo.passou = execucaoOk && !falhouAntes;
      if (mundo.codigo !== "cml_rollback_sem_execucao") mundo.codigo = null;
      continue;
    }
    if (passo.tipo === "revogar") {
      if (
        mundo.sessao?.binding_state === "write_temporario"
        || mundo.sessao?.binding_state === "inconsistente_bloqueado"
        || mundo.alias === "write"
      ) {
        return abortar("cml_cleanup_pendente", "inconsistente_bloqueado");
      }
      if (mundo.sessao) mundo.sessao.status = "revogada";
      mundo.estado = "cleanup_confirmado";
      mundo.codigo = null;
    }
  }
  if (
    mundo.alias !== "ro"
    || mundo.sessao?.binding_state === "write_temporario"
    || mundo.estado === "abortado_recuperavel"
    || mundo.estado === "sessao_valida"
  ) {
    mundo.passou = false;
  }
  return mundo;
}
