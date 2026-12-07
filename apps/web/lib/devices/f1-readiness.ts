/**
 * Estados honestos de readiness F1 (CML / FortiGate) — somente leitura.
 * Não autoriza escrita, launch AWX nem cadastro de segredo em página pública.
 */

export const F1_READYNESS_STATES = [
  "ready_to_configure",
  "awaiting_ro_credential",
  "awaiting_destination",
  "awaiting_host_identity",
  "discovery_partial",
  "read_failed",
  "read_complete",
  "cleanup_done",
  "blocked_by_policy",
] as const;

export type F1ReadinessState = (typeof F1_READYNESS_STATES)[number];

/**
 * Vocabulário operacional comum (`specs/f1-lab-readiness-common/operational-states.md`)
 * — alias documental ↔ estado de UI.
 */
export const F1_OPERATIONAL_STATES = [
  "readiness",
  "credential_pending",
  "destination_pending",
  "host_identity_pending",
  "validate_success",
  "discovery_partial",
  "blocked_by_policy",
  "cleanup_confirmed",
] as const;

export type F1OperationalState = (typeof F1_OPERATIONAL_STATES)[number];

export type F1LabKind = "cml_controller" | "ios_xe_node" | "fortigate_appliance";

export const F1_LAB_KINDS = [
  "cml_controller",
  "ios_xe_node",
  "fortigate_appliance",
] as const;

/**
 * Ações RBAC exigidas no fluxo F1 (matriz `@netops/contracts`).
 * Nenhum caminho F1 concede WRITE / AWX launch.
 */
export const F1_RBAC_ACTIONS = [
  "credential.create",
  "credential.read",
  "destination.manage",
  "destination.read",
  "device.create",
  "device.read",
  "device.validate",
  "device.host_identity.confirm",
] as const;

export type F1RbacAction = (typeof F1_RBAC_ACTIONS)[number];

export const ROTULO_F1_READYNESS: Readonly<Record<F1ReadinessState, string>> = {
  ready_to_configure: "Pronto para configurar (lab declarado)",
  awaiting_ro_credential: "Aguardando credencial RO",
  awaiting_destination: "Aguardando destino / autorização de tenant",
  awaiting_host_identity: "Aguardando confirmação de identidade (sem TOFU)",
  discovery_partial: "Descoberta parcial — campos ausentes não inventados",
  read_failed: "Validação de leitura falhou",
  read_complete: "Leitura RO concluída (sessão F1 ok)",
  cleanup_done: "Cleanup confirmado",
  blocked_by_policy: "Bloqueado por política (RBAC, allowlist ou gate)",
};

export const ROTULO_F1_LAB: Readonly<Record<F1LabKind, string>> = {
  cml_controller: "Controller CML (≠ nó IOS-XE)",
  ios_xe_node: "Nó IOS-XE no lab CML",
  fortigate_appliance: "FortiGate-VM (appliance FortiOS)",
};

/** Descrição curta do papel — distingue visualmente os três alvos F1. */
export const DESCRICAO_F1_LAB: Readonly<Record<F1LabKind, string>> = {
  cml_controller:
    "Orquestra labs via API HTTPS do controller. Não é o nó de rede IOS-XE.",
  ios_xe_node:
    "Equipamento simulado no lab CML. Validate por SSH — distinto do controller.",
  fortigate_appliance:
    "Appliance FortiOS (não host Ubuntu). Sem SSH ubuntu@; cofre só em VM Linux NetOps.",
};

/**
 * Tom visual por alvo (classe de borda/acento). Cor nunca é o único meio —
 * sempre acompanhar de rótulo textual (`ROTULO_F1_LAB`).
 */
export const TOM_VISUAL_F1_LAB: Readonly<
  Record<F1LabKind, { border: string; accent: string; badge: string }>
> = {
  cml_controller: {
    border: "border-sky-800",
    accent: "text-sky-800 dark:text-sky-200",
    badge: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  },
  ios_xe_node: {
    border: "border-violet-800",
    accent: "text-violet-800 dark:text-violet-200",
    badge: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  },
  fortigate_appliance: {
    border: "border-orange-800",
    accent: "text-orange-800 dark:text-orange-200",
    badge: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  },
};

export const TOM_VISUAL_F1_ESTADO: Readonly<
  Record<F1ReadinessState, { border: string; text: string }>
> = {
  ready_to_configure: {
    border: "border-[var(--netops-border)]",
    text: "text-[var(--netops-muted)]",
  },
  awaiting_ro_credential: {
    border: "border-amber-800",
    text: "text-amber-800 dark:text-amber-200",
  },
  awaiting_destination: {
    border: "border-amber-800",
    text: "text-amber-800 dark:text-amber-200",
  },
  awaiting_host_identity: {
    border: "border-amber-800",
    text: "text-amber-800 dark:text-amber-200",
  },
  discovery_partial: {
    border: "border-[var(--netops-border)]",
    text: "text-[var(--netops-text)]",
  },
  read_failed: {
    border: "border-amber-900",
    text: "text-amber-900 dark:text-amber-100",
  },
  read_complete: {
    border: "border-[var(--netops-accent)]",
    text: "text-[var(--netops-accent-soft)]",
  },
  cleanup_done: {
    border: "border-[var(--netops-accent-strong)]",
    text: "text-[var(--netops-accent-soft)]",
  },
  blocked_by_policy: {
    border: "border-red-900",
    text: "text-red-800 dark:text-red-200",
  },
};

/** Mensagem uniforme para falha de autenticação — nunca detalhe de token/JWT/senha. */
export const MENSAGEM_F1_AUTH_FAILURE =
  "Falha de autenticação RO. Revise o alias e a versão no cofre — sem detalhe de segredo nesta tela.";

/** Sessão / perfil sem permissão para o passo F1 — sem eco de claims ou headers. */
export const MENSAGEM_F1_SESSAO_NAO_AUTORIZADA =
  "Sessão não autorizada para este passo F1. Revise o perfil RBAC no escopo ativo — sem detalhe de permissão nesta tela.";

/** Loading — validação RO em andamento (sem detalhes de canal/credencial). */
export const MENSAGEM_F1_CARREGANDO =
  "Validação de leitura em andamento. Aguarde o veredito — sem mutação neste passo.";

/**
 * Empty honesto — lab F1 sem validação ainda (≠ erro; ≠ GO).
 * Usado quando estado é ready_to_configure e não há veredito.
 */
export const MENSAGEM_F1_EMPTY =
  "Nenhuma validação F1 neste dispositivo ainda. Configure destino e credencial RO, depois valide.";

/**
 * Copy operador para vereditos técnicos de conectividade/TLS/protocolo.
 * Descreve a regra (ADR-0021) — nunca stack, endpoint sensível ou segredo.
 */
export const MENSAGEM_F1_VEREDITO_TECNICO: Readonly<
  Record<
    | "unreachable"
    | "timeout"
    | "tls_or_cert_error"
    | "protocol_unavailable",
    string
  >
> = {
  unreachable:
    "Destino inalcançável na rede autorizada. Verifique alcance e allowlist — sem detalhe de rota nesta tela.",
  timeout:
    "Tempo limite esgotado na leitura RO. Tente de novo após estabilizar o lab — sem detalhe de canal nesta tela.",
  tls_or_cert_error:
    "Erro de TLS/certificado do equipamento. Confirme identidade e cadeia no lab — fingerprint completo nunca nesta tela.",
  protocol_unavailable:
    "Protocolo ou porta indisponível para leitura. Confirme método homologado do lab — sem endpoint sensível nesta tela.",
};

/** Estados que leitores de tela devem anunciar como alerta (erro/bloqueio). */
export function ehEstadoF1Alerta(estado: F1ReadinessState): boolean {
  return estado === "read_failed" || estado === "blocked_by_policy";
}

/** Ações sugeridas honestas — sem AWX, WRITE, allowlist apply ou launch. */
export const ACAO_SUGERIDA_F1: Readonly<Record<F1ReadinessState, string>> = {
  ready_to_configure:
    "Dispare validação de leitura neste inventário.",
  awaiting_ro_credential:
    "Vincule credencial RO no inventário (alias no cofre fora desta tela) e valide.",
  awaiting_destination:
    "Complete org/ambiente ativo, vendor/plataforma e endereço autorizados.",
  awaiting_host_identity:
    "Compare o fingerprint truncado observado e confirme a identidade explicitamente — sem TOFU nem FP completo nesta tela.",
  discovery_partial:
    "Aceite o subset documentado ou complete o escopo do lab — sem inventar campos.",
  read_failed:
    "Corrija alcance, TLS ou protocolo no lab e valide de novo — sem contornar allowlist nem expor segredo.",
  read_complete:
    "Sessão F1 de leitura concluída. Discovery sanitizada disponível quando coletada — sem WRITE/AWX.",
  cleanup_done:
    "Cleanup confirmado. Arquive evidência sanitizada; nenhum WRITE residual esperado.",
  blocked_by_policy:
    "Não contorne: revise RBAC, destino autorizado ou gate da sessão F1.",
};

const PLATAFORMA_PARA_LAB: Readonly<Record<string, F1LabKind>> = {
  cml: "cml_controller",
  "ios-xe": "ios_xe_node",
  fortios: "fortigate_appliance",
};

const OPERACIONAL_PARA_UI: Readonly<Record<F1OperationalState, F1ReadinessState>> = {
  readiness: "ready_to_configure",
  credential_pending: "awaiting_ro_credential",
  destination_pending: "awaiting_destination",
  host_identity_pending: "awaiting_host_identity",
  validate_success: "read_complete",
  discovery_partial: "discovery_partial",
  blocked_by_policy: "blocked_by_policy",
  cleanup_confirmed: "cleanup_done",
};

/** Resolve o alvo F1 a partir do catálogo Inc 2 — `null` se fora de CML/Forti F1. */
export function labKindDePlataforma(
  platformId: string | null | undefined,
): F1LabKind | null {
  if (!platformId) return null;
  return PLATAFORMA_PARA_LAB[platformId] ?? null;
}

export function ehAlvoF1(platformId: string | null | undefined): boolean {
  return labKindDePlataforma(platformId) !== null;
}

/** Mapeia estado operacional documental → estado de UI F1. */
export function estadoF1DeOperacional(
  operacional: string | null | undefined,
): F1ReadinessState {
  if (!operacional) return "ready_to_configure";
  if ((F1_OPERATIONAL_STATES as readonly string[]).includes(operacional)) {
    return OPERACIONAL_PARA_UI[operacional as F1OperationalState];
  }
  return "ready_to_configure";
}

export type EstadoF1DeVereditoOpcoes = {
  /** CML/outros: success com discovery.partial não é leitura completa. */
  discoveryPartial?: boolean;
};

/** Mapeia veredito Inc 2 → estado F1 (sem sugerir escrita). */
export function estadoF1DeVeredito(
  veredito: string | null | undefined,
  opcoes?: EstadoF1DeVereditoOpcoes,
): F1ReadinessState {
  switch (veredito) {
    case "success":
      return opcoes?.discoveryPartial ? "discovery_partial" : "read_complete";
    case "host_identity_pending":
      return "awaiting_host_identity";
    case "host_identity_untrusted":
    case "target_out_of_range":
    case "insufficient_authorization":
    case "method_incompatible":
      return "blocked_by_policy";
    case "auth_failure":
    case "credential_version_unavailable":
      return "awaiting_ro_credential";
    case "unreachable":
    case "timeout":
    case "tls_or_cert_error":
    case "protocol_unavailable":
      return "read_failed";
    default:
      return "ready_to_configure";
  }
}

/** Veredito técnico de conectividade/TLS/protocolo (ADR-0021) — copy sem segredo. */
export function mensagemF1VereditoTecnico(
  veredito: string | null | undefined,
): string | null {
  if (
    veredito === "unreachable" ||
    veredito === "timeout" ||
    veredito === "tls_or_cert_error" ||
    veredito === "protocol_unavailable"
  ) {
    return MENSAGEM_F1_VEREDITO_TECNICO[veredito];
  }
  return null;
}

export type EstadoF1DeContexto = {
  /** Alias RO vinculado ao device. */
  temCredencialRo?: boolean;
  /** Destino / cadastro completo (org, ambiente, vendor, endereço). */
  destinoCompleto?: boolean;
  /** Perfil da sessão pode executar o passo (validate / confirm / read). */
  sessaoAutorizada?: boolean;
  veredito?: string | null;
  discoveryPartial?: boolean;
};

/**
 * Deriva estado F1 a partir do contexto de inventário + veredito.
 * Precedência: sessão não autorizada → destino → credencial → veredito.
 */
export function estadoF1DeContexto(ctx: EstadoF1DeContexto): F1ReadinessState {
  if (ctx.sessaoAutorizada === false) return "blocked_by_policy";
  if (ctx.destinoCompleto === false) return "awaiting_destination";
  if (ctx.temCredencialRo === false) return "awaiting_ro_credential";
  return estadoF1DeVeredito(
    ctx.veredito,
    ctx.discoveryPartial === undefined
      ? undefined
      : { discoveryPartial: ctx.discoveryPartial },
  );
}

export function mensagemF1BloqueioEscrita(lab: F1LabKind): string {
  return (
    `${ROTULO_F1_LAB[lab]}: F1 é somente leitura. ` +
    "Não há launch, playbook de mudança nem credencial WRITE neste fluxo."
  );
}

/**
 * Copy operador para veredito — `auth_failure` uniforme (sem vazar detalhe).
 * Nunca sugere AWX, apply de allowlist ou escrita.
 */
export function mensagemF1DeVeredito(
  veredito: string | null | undefined,
  lab: F1LabKind,
  opcoes?: { discoveryPartial?: boolean },
): string {
  if (veredito === "auth_failure" || veredito === "credential_version_unavailable") {
    return MENSAGEM_F1_AUTH_FAILURE;
  }
  if (veredito === "insufficient_authorization") {
    return `${ROTULO_F1_READYNESS.blocked_by_policy}. ${ACAO_SUGERIDA_F1.blocked_by_policy}`;
  }
  if (veredito === "host_identity_pending") {
    return "Conectividade OK — confirme a identidade do equipamento (sem TOFU).";
  }
  const tecnico = mensagemF1VereditoTecnico(veredito);
  if (tecnico) {
    return `${ROTULO_F1_READYNESS.read_failed} · ${ROTULO_F1_LAB[lab]}. ${tecnico}`;
  }
  if (veredito === "success") {
    const estado = estadoF1DeVeredito("success", opcoes);
    if (estado === "discovery_partial") {
      return `${ROTULO_F1_READYNESS.discovery_partial} · ${ROTULO_F1_LAB[lab]}. ${ACAO_SUGERIDA_F1.discovery_partial}`;
    }
    return `Leitura RO concluída · ${ROTULO_F1_LAB[lab]}.`;
  }
  const estado = estadoF1DeVeredito(veredito);
  return `${ROTULO_F1_READYNESS[estado]}. ${ACAO_SUGERIDA_F1[estado]}`;
}

export function acaoSugeridaF1(estado: F1ReadinessState): string {
  return ACAO_SUGERIDA_F1[estado];
}

/**
 * Detecta sugestões afirmativas de escrita / AWX / allowlist apply.
 * Negativas honestas ("Não há launch…") são permitidas.
 */
export function copyF1SugereEscrita(texto: string): boolean {
  const t = texto.toLowerCase();
  const afirmativos = [
    /\bdispare\s+awx\b/,
    /\blaunch\s+awx\b/,
    /\bexecute\s+o\s+plano\b/,
    /\baplicar\s+allowlist\b/,
    /\ballowlist\s+apply\b/,
    /\buse\s+credencial\s+write\b/,
    /\bvincule\s+credencial\s+write\b/,
    /\bsc-119\b/,
    /\bsc-134\b(?!\s*-?\s*r\b)/,
  ];
  return afirmativos.some((re) => re.test(t));
}

/**
 * Heurística de sanitização de copy/DOM F1 — rejeita Authorization/JWT/Bearer
 * e valores típicos de segredo. Não substitui varredura gitleaks.
 */
export function textoF1VazaSegredo(texto: string): boolean {
  if (/authorization\s*:/i.test(texto)) return true;
  if (/\bBearer\s+[A-Za-z0-9._\-+=/]{8,}/.test(texto)) return true;
  if (/\b(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/.test(texto)) {
    return true;
  }
  if (/\b(api[_-]?token|jwt|password|passwd|secret)\s*[:=]\s*\S+/i.test(texto)) {
    return true;
  }
  return false;
}
