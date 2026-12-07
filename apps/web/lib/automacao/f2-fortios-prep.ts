/**
 * Prep F2 FortiGate (SC-FTG-W) — interfaces fail-closed.
 *
 * Não cria sessão operacional, não lança AWX, não aplica allowlist,
 * não inventa policy/VDOM/interface. Distinto de SC-134 e F2 CML.
 *
 * Path F2 deste ciclo: address_object (≠ firewall_policy legado no simulador).
 * Não altera policy, NAT, rota, interface nem VDOM.
 */

/** Gate de escrita Forti lab — ≠ SC-FTG-R. */
export const F2_FORTIOS_GATE_ID = "SC-FTG-W" as const;

/** Alias RO existente (F1). */
export const F2_FORTIOS_ALIAS_RO = "fortigate-lab-ro" as const;

/** Alias WRITE planejado — metadata only até UI/humano. NÃO criar neste ciclo. */
export const F2_FORTIOS_ALIAS_WRITE = "fortigate-lab-write" as const;

/**
 * lab_class path address_object.
 * Sim e HW compartilham a classe; distinção por inventory group —
 * nunca inventar binding.
 */
export const F2_FORTIOS_LAB_CLASS_HW = "lab_fortios_address_object" as const;

/**
 * Mesma lab_class do path address; sim ≠ HW pelo inventory group
 * (legado `simulador_fortios_policy` permanece em LAB_CLASSES para policy sim).
 */
export const F2_FORTIOS_LAB_CLASS_SIM = "lab_fortios_address_object" as const;

/** Inventory group documental do simulador address — não cadastrar aqui. */
export const F2_FORTIOS_SIM_INVENTORY_GROUP = "lab_fortios_address_object" as const;

export const F2_FORTIOS_SOD_POLICY = "strict" as const;

/**
 * Classe de comando F2 lab — Address Object (create → RO present → delete → RO absent).
 */
export const F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT = "address_object" as const;

/**
 * Operação tipada `address_object` marcada PREPARED neste ciclo de prep.
 * Não inventa nome/subnet/VDOM — parâmetros reais ficam para decisão humana / sessão.
 */
export const F2_FORTIOS_ADDRESS_OBJECT_PREPARED = true as const;

/** Alias documental — readiness/UX consome o mesmo flag. */
export const F2_FORTIOS_OPERATION_PREPARED = F2_FORTIOS_ADDRESS_OBJECT_PREPARED;

/**
 * Token só de documentação nos alvos — **não** é id de objeto/appliance.
 * Marca que params de sessão (nome/tipo/endereço/VDOM) ainda serão preenchidos pelo humano.
 */
export const F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC = "session_params_required" as const;

/** Par produto documental — não autoriza I/O mutador sem WRITE + sessão. */
export const F2_FORTIOS_PRODUCT_PAIR = {
  vendor: "fortios",
  command_class: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
} as const;

/** Classes bloqueadas neste helper de gate F2 address. */
export const F2_FORTIOS_COMMAND_CLASSES_BLOQUEADAS = [
  "firewall_policy",
  "nat",
  "route",
] as const;

/**
 * Vereditos de prep/governança SC-FTG-W.
 * `PRECHECK_READY` = gates técnicos verdes; ainda **não** autoriza execução real
 * (exige alias WRITE + sessão). Sinônimo legado documental: READY_FOR_F2_PRECHECK.
 */
export const F2_FORTIOS_PREP_VERDICTS = [
  "PRECHECK_READY",
  "PENDING_WRITE_CREDENTIAL",
  "PENDING_OPERATION_DEFINITION",
  "PENDING_SECURITY_DECISION",
  "BLOCKED",
] as const;

export type F2FortiosPrepVerdict = (typeof F2_FORTIOS_PREP_VERDICTS)[number];

/** Sinônimo legado — preferir `PRECHECK_READY` no código e na UX. */
export const F2_FORTIOS_PREP_VERDICT_LEGACY_PRECHECK = "READY_FOR_F2_PRECHECK" as const;

/**
 * Veredito de execução real — o módulo de **prep** nunca o emite.
 * Só faria sentido com operação tipada conhecida + alias WRITE + sessão ativa.
 */
export const F2_FORTIOS_EXECUTION_VERDICT = "READY_FOR_EXECUTION" as const;

export type F2FortiosExecutionVerdict = typeof F2_FORTIOS_EXECUTION_VERDICT;

export type F2FortiosOperacaoTipada = {
  /** Tipo lógico declarado (ex. address_object) — vazio = Unknown. */
  tipo: string | null;
  /**
   * Alvos / tokens documentais. Para `address_object` PREPARED use apenas
   * `session_params_required` — nunca inventar nome, IP, policyid ou VDOM.
   * Na sessão futura: nomes lab reais (prefixo netops-lab-).
   */
  alvosDeclarados: readonly string[];
  /**
   * Nome do address object quando o shape do plano declara `name`
   * (prefixo lab). Alternativa a alvosDeclarados para operacaoDefinida.
   */
  name?: string | null;
};

export type F2FortiosPrepInput = {
  f1RoPass: boolean;
  hostIdentityTlsConfirmada: boolean;
  aliasWritePresente: boolean;
  /** Sessão F2 Forti ativa — neste ciclo de prep deve ser false. */
  sessaoF2Ativa: boolean;
  operacao: F2FortiosOperacaoTipada;
  /** Bloqueio de política/RBAC explícito. */
  bloqueadoPorPolitica?: boolean;
};

export type F2FortiosPrepAssessment = {
  gateId: typeof F2_FORTIOS_GATE_ID;
  verdict: F2FortiosPrepVerdict;
  operacaoDefinida: boolean;
  mutacaoPermitida: false;
  motivos: readonly string[];
  codigoFailClosed: string | null;
};

/**
 * Só `address_object` é permitido neste helper F2.
 * `firewall_policy` / `nat` / `route` → não permitidos.
 */
export function operacaoPermitidaF2Fortios(commandClass: string): boolean {
  return commandClass.trim() === F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT;
}

function nomeAddressDeclarado(op: F2FortiosOperacaoTipada): boolean {
  const name = (op.name ?? "").trim();
  if (name.length > 0) return true;
  return op.alvosDeclarados.some(
    (a) =>
      typeof a === "string" &&
      a.trim().length > 0 &&
      a.trim() !== F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  );
}

/**
 * Operação tipada definida.
 * `address_object` + `F2_FORTIOS_ADDRESS_OBJECT_PREPARED` basta (classe sozinha),
 * sem exigir ids de appliance. Alternativa: name/alvo lab real declarado.
 * Outros tipos ainda exigem ≥1 alvo declarado (e serão bloqueados por permitida).
 */
export function operacaoF2FortiosDefinida(
  op: F2FortiosOperacaoTipada | null | undefined,
): boolean {
  if (!op) return false;
  const tipo = (op.tipo ?? "").trim();
  if (!tipo) return false;
  if (tipo === F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT) {
    if (F2_FORTIOS_ADDRESS_OBJECT_PREPARED) return true;
    return nomeAddressDeclarado(op);
  }
  return op.alvosDeclarados.length > 0;
}

/**
 * Avalia preparação F2 Forti sem I/O.
 * Mutação **sempre** `false` neste módulo (prep).
 */
export function avaliarPrepF2Fortios(
  input: F2FortiosPrepInput,
): F2FortiosPrepAssessment {
  const motivos: string[] = [];
  const opOk = operacaoF2FortiosDefinida(input.operacao);
  const tipo = (input.operacao.tipo ?? "").trim();

  if (input.bloqueadoPorPolitica) {
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "BLOCKED",
      operacaoDefinida: opOk,
      mutacaoPermitida: false,
      motivos: ["bloqueado_por_politica"],
      codigoFailClosed: "f2_fortios_bloqueado_por_politica",
    };
  }

  if (!input.f1RoPass || !input.hostIdentityTlsConfirmada) {
    motivos.push("f1_ou_host_identity_pendente");
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "BLOCKED",
      operacaoDefinida: opOk,
      mutacaoPermitida: false,
      motivos,
      codigoFailClosed: "f2_fortios_pre_req_f1_ausente",
    };
  }

  if (!opOk) {
    motivos.push("operacao_f2_nao_definida");
    if (!input.aliasWritePresente) {
      motivos.push("alias_write_ausente");
    }
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "PENDING_OPERATION_DEFINITION",
      operacaoDefinida: false,
      mutacaoPermitida: false,
      motivos,
      codigoFailClosed: "f2_fortios_operacao_nao_definida",
    };
  }

  if (!operacaoPermitidaF2Fortios(tipo)) {
    motivos.push("operacao_f2_nao_permitida");
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "BLOCKED",
      operacaoDefinida: true,
      mutacaoPermitida: false,
      motivos,
      codigoFailClosed: "f2_fortios_operacao_nao_permitida",
    };
  }

  if (!input.aliasWritePresente) {
    motivos.push("alias_write_ausente");
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "PENDING_WRITE_CREDENTIAL",
      operacaoDefinida: true,
      mutacaoPermitida: false,
      motivos,
      codigoFailClosed: "f2_fortios_write_ausente",
    };
  }

  if (input.sessaoF2Ativa) {
    motivos.push("sessao_f2_inesperada_no_prep");
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "PENDING_SECURITY_DECISION",
      operacaoDefinida: true,
      mutacaoPermitida: false,
      motivos,
      codigoFailClosed: "f2_fortios_sessao_inesperada",
    };
  }

  motivos.push("pronto_para_precheck_ro_futuro");
  return {
    gateId: F2_FORTIOS_GATE_ID,
    verdict: "PRECHECK_READY",
    operacaoDefinida: true,
    mutacaoPermitida: false,
    motivos,
    codigoFailClosed: null,
  };
}

export type F2FortiosExecucaoAssessment = {
  gateId: typeof F2_FORTIOS_GATE_ID;
  /** Prep nunca devolve READY_FOR_EXECUTION se op/alias desconhecidos. */
  verdict: F2FortiosExecutionVerdict | "EXECUTION_BLOCKED";
  execucaoPermitida: false;
  motivos: readonly string[];
};

/**
 * Avaliação de execução real — fail-closed.
 * Nunca retorna `READY_FOR_EXECUTION` se operação tipada ou alias WRITE forem
 * desconhecidos/ausentes. Neste ciclo de prep, mutação permanece bloqueada mesmo
 * com gates técnicos verdes (`PRECHECK_READY` ≠ execução).
 */
export function avaliarExecucaoF2Fortios(input: {
  operacaoTipo: string | null | undefined;
  aliasWritePresente: boolean;
  sessaoF2Ativa: boolean;
}): F2FortiosExecucaoAssessment {
  const motivos: string[] = [];
  const tipo = (input.operacaoTipo ?? "").trim();
  const opConhecida =
    tipo.length > 0 && operacaoPermitidaF2Fortios(tipo);

  if (!opConhecida) {
    motivos.push("operacao_desconhecida_ou_nao_permitida");
  }
  if (!input.aliasWritePresente) {
    motivos.push("alias_write_ausente");
  }
  if (!input.sessaoF2Ativa) {
    motivos.push("sessao_f2_ausente");
  }

  // Prep / preflight: nunca autorizar execução real por este helper.
  if (!opConhecida || !input.aliasWritePresente) {
    return {
      gateId: F2_FORTIOS_GATE_ID,
      verdict: "EXECUTION_BLOCKED",
      execucaoPermitida: false,
      motivos:
        motivos.length > 0
          ? motivos
          : ["ready_for_execution_proibido_sem_op_ou_alias"],
    };
  }

  return {
    gateId: F2_FORTIOS_GATE_ID,
    verdict: "EXECUTION_BLOCKED",
    execucaoPermitida: false,
    motivos: [...motivos, "execucao_real_fora_do_modulo_prep"],
  };
}

/** True somente se o veredito de prep for PRECHECK_READY (não é execução). */
export function ehPrecheckReadyF2Fortios(
  verdict: F2FortiosPrepVerdict,
): boolean {
  return verdict === "PRECHECK_READY";
}

/**
 * Recusa qualquer caminho mutador Forti HW neste ciclo.
 * Simulador HTTP não é caminho F2 appliance.
 */
export function recusarMutacaoF2FortiosHw(motivo?: string): {
  ok: false;
  codigo: string;
  gateId: typeof F2_FORTIOS_GATE_ID;
} {
  return {
    ok: false,
    codigo: motivo ?? "f2_fortios_mutacao_nao_autorizada_prep",
    gateId: F2_FORTIOS_GATE_ID,
  };
}

/** Slugs do simulador — policy legado + address F2 sim (não são HW appliance). */
export const F2_FORTIOS_SIM_PLAYBOOK_SLUGS = [
  "lab-fortios-fw-policy",
  "lab-fortios-fw-policy-rollback",
  "lab-fortios-address-object",
  "lab-fortios-address-object-rollback",
] as const;

/** Slugs HW appliance Forti address_object (SC-FTG-W) — ≠ simulador. */
export const F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS = [
  "lab-fortios-address-object-hw",
  "lab-fortios-address-object-hw-rollback",
] as const;

export function ehPlaybookSimuladorFortios(slug: string | null | undefined): boolean {
  if (!slug) return false;
  return (F2_FORTIOS_SIM_PLAYBOOK_SLUGS as readonly string[]).includes(slug);
}

/**
 * HW F2 Forti address_object — slugs catalogados após homologação estrutural
 * (hashes + catálogo DB + inventário lógico). Launch real ainda exige sessão
 * SC-FTG-W, WRITE, pré-check RO e allowlist (não é este helper).
 */
export function ehPlaybookHwF2FortiosHomologado(
  slug: string | null | undefined,
): boolean {
  if (!slug) return false;
  return (F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS as readonly string[]).includes(
    slug,
  );
}
