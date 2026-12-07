/**
 * Painel de readiness F1 (CML controller · IOS-XE · FortiGate) — somente leitura.
 * Cor nunca é o único meio: rótulos textuais + aria-label.
 * Empty / loading / error: status polite vs alert assertive (axe wcag2aa).
 * IOS-XE: feature-set L2 capable vs IOL unsupported (sem inventar dados).
 */

import {
  ACAO_SUGERIDA_F1,
  DESCRICAO_F1_LAB,
  MENSAGEM_F1_AUTH_FAILURE,
  MENSAGEM_F1_CARREGANDO,
  MENSAGEM_F1_EMPTY,
  MENSAGEM_F1_SESSAO_NAO_AUTORIZADA,
  ROTULO_F1_LAB,
  ROTULO_F1_READYNESS,
  TOM_VISUAL_F1_ESTADO,
  TOM_VISUAL_F1_LAB,
  ehEstadoF1Alerta,
  estadoF1DeContexto,
  mensagemF1BloqueioEscrita,
  mensagemF1VereditoTecnico,
  type F1LabKind,
  type F1ReadinessState,
} from "@/lib/devices/f1-readiness.js";
import {
  MENSAGEM_LAB_READINESS_CAMPAIGN,
  ROTULO_LAB_READINESS_CAMPAIGN,
  avaliarCopyFeatureSetCampanha,
} from "@/lib/devices/lab-readiness-campaign-copy.js";

export type F1ReadinessPanelProps = {
  lab: F1LabKind;
  /** Último veredito Inc 2 conhecido (client-side após validate). */
  veredito?: string | null;
  /** Sobrescreve o estado derivado do contexto/veredito. */
  estado?: F1ReadinessState;
  /** Quando true com veredito success → discovery_partial (ex.: CML sem JWT). */
  discoveryPartial?: boolean;
  /** Alias RO vinculado — false → credential_pending. */
  temCredencialRo?: boolean;
  /** Cadastro/destino completo — false → destination_pending. */
  destinoCompleto?: boolean;
  /** false → blocked_by_policy / sessão não autorizada. */
  sessaoAutorizada?: boolean;
  /**
   * Tags do device (só lidas) — feature-set IOS-XE.
   * Nunca inventa appliance data; ausente → não avalia capable.
   */
  tags?: readonly string[] | null;
  /** Discovery reportado (model/OS) — opcional para marcadores IOL. */
  reportedModel?: string | null;
  osVersion?: string | null;
  /** Validação RO em andamento — anuncia loading sem segredo. */
  carregando?: boolean;
  className?: string;
};

export function F1ReadinessPanel({
  lab,
  veredito = null,
  estado: estadoProp,
  discoveryPartial = false,
  temCredencialRo,
  destinoCompleto,
  sessaoAutorizada,
  tags = null,
  reportedModel = null,
  osVersion = null,
  carregando = false,
  className = "",
}: F1ReadinessPanelProps) {
  const estado =
    estadoProp ??
    estadoF1DeContexto({
      veredito,
      discoveryPartial,
      ...(temCredencialRo === undefined ? {} : { temCredencialRo }),
      ...(destinoCompleto === undefined ? {} : { destinoCompleto }),
      ...(sessaoAutorizada === undefined ? {} : { sessaoAutorizada }),
    });
  const tomLab = TOM_VISUAL_F1_LAB[lab];
  const tomEstado = TOM_VISUAL_F1_ESTADO[estado];
  const authFailure =
    veredito === "auth_failure" || veredito === "credential_version_unavailable";
  const sessaoNegada = sessaoAutorizada === false;
  const msgTecnica = mensagemF1VereditoTecnico(veredito);
  const emptyHonesto =
    !carregando &&
    !veredito &&
    estado === "ready_to_configure" &&
    temCredencialRo !== false &&
    destinoCompleto !== false &&
    sessaoAutorizada !== false;
  const alerta =
    !carregando &&
    (ehEstadoF1Alerta(estado) || authFailure || sessaoNegada || Boolean(msgTecnica));

  const featureCopy =
    lab === "ios_xe_node"
      ? avaliarCopyFeatureSetCampanha({
          tags,
          reportedModel,
          osVersion,
        })
      : null;

  const sessaoOuCleanup =
    estado === "cleanup_done"
      ? {
          rotulo: ROTULO_LAB_READINESS_CAMPAIGN.cleanup_done,
          mensagem: MENSAGEM_LAB_READINESS_CAMPAIGN.cleanup_done,
        }
      : estado === "read_complete"
        ? {
            rotulo: ROTULO_F1_READYNESS.read_complete,
            mensagem: ACAO_SUGERIDA_F1.read_complete,
          }
        : null;

  return (
    <section
      role="region"
      aria-label={`Readiness F1 — ${ROTULO_F1_LAB[lab]}`}
      aria-busy={carregando ? true : undefined}
      aria-live="polite"
      aria-atomic="false"
      data-testid="f1-readiness-panel"
      data-f1-lab={lab}
      data-f1-estado={estado}
      data-f1-feature-set={featureCopy?.estado ?? ""}
      data-f1-carregando={carregando ? "true" : "false"}
      className={`mt-2 space-y-2 rounded border p-3 text-sm ${tomLab.border} ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded px-2 py-0.5 font-mono text-xs ${tomLab.badge}`}
          data-testid="f1-lab-badge"
        >
          F1 · {ROTULO_F1_LAB[lab]}
        </span>
        <span
          className={`font-medium ${tomEstado.text}`}
          data-testid="f1-estado-rotulo"
        >
          {ROTULO_F1_READYNESS[estado]}
        </span>
      </div>

      <p className={`text-xs ${tomLab.accent}`}>{DESCRICAO_F1_LAB[lab]}</p>

      {carregando ? (
        <p
          className="text-[var(--netops-text)]"
          role="status"
          aria-live="polite"
          data-testid="f1-carregando"
        >
          {MENSAGEM_F1_CARREGANDO}
        </p>
      ) : (
        <p className="text-[var(--netops-muted)]" data-testid="f1-acao-sugerida">
          {ACAO_SUGERIDA_F1[estado]}
        </p>
      )}

      {emptyHonesto ? (
        <p
          className="text-xs text-[var(--netops-muted)]"
          role="status"
          aria-live="polite"
          data-testid="f1-empty"
        >
          {MENSAGEM_F1_EMPTY}
        </p>
      ) : null}

      {sessaoOuCleanup ? (
        <p
          className="text-xs text-[var(--netops-accent-soft)]"
          role="status"
          aria-live="polite"
          data-testid="f1-campanha-sessao-cleanup"
        >
          {sessaoOuCleanup.rotulo}. {sessaoOuCleanup.mensagem}
        </p>
      ) : null}

      {featureCopy ? (
        <p
          className={
            featureCopy.estado === "feature_set_l2_capable"
              ? "text-xs text-[var(--netops-accent-soft)]"
              : "text-xs text-amber-800 dark:text-amber-200"
          }
          role="status"
          aria-live="polite"
          data-testid="f1-feature-set"
        >
          {featureCopy.rotulo}. {featureCopy.mensagem}
        </p>
      ) : null}

      {sessaoNegada && (
        <p
          className="text-red-800 dark:text-red-200"
          role="alert"
          aria-live="assertive"
          data-testid="f1-sessao-nao-autorizada"
        >
          {MENSAGEM_F1_SESSAO_NAO_AUTORIZADA}
        </p>
      )}

      {authFailure && !sessaoNegada && (
        <p
          className="text-amber-900 dark:text-amber-100"
          role="alert"
          aria-live="assertive"
          data-testid="f1-auth-failure"
        >
          {MENSAGEM_F1_AUTH_FAILURE}
        </p>
      )}

      {msgTecnica && !sessaoNegada && !authFailure ? (
        <p
          className="text-amber-900 dark:text-amber-100"
          role="alert"
          aria-live="assertive"
          data-testid="f1-veredito-tecnico"
        >
          {msgTecnica}
        </p>
      ) : null}

      {alerta && estado === "blocked_by_policy" && !sessaoNegada ? (
        <p
          className="text-red-800 dark:text-red-200"
          role="alert"
          aria-live="assertive"
          data-testid="f1-bloqueio-politica"
        >
          {ROTULO_F1_READYNESS.blocked_by_policy}. {ACAO_SUGERIDA_F1.blocked_by_policy}
        </p>
      ) : null}

      <p
        className="border-t border-[var(--netops-border)] pt-2 font-mono text-xs text-[var(--netops-muted)]"
        data-testid="f1-bloqueio-escrita"
      >
        {mensagemF1BloqueioEscrita(lab)}
      </p>
    </section>
  );
}
