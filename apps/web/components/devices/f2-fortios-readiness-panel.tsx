/**
 * Painel F2 FortiGate — prep/governança. Sem token, FP completo ou mutação.
 * Operação tipada: address_object (PREPARED). Sem botão de execução real.
 * Distingue DEV_READY vs live GO; vault / SoD / janela / PRECHECK_* (D3)
 * com copy de campanha. Empty / loading / error: polite vs alert (axe wcag2aa).
 */

import {
  ACAO_SUGERIDA_F2_FORTIOS,
  F2_FORTIOS_UX_META,
  MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA,
  MENSAGEM_F2_FORTIOS_CARREGANDO,
  MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO,
  MENSAGEM_F2_FORTIOS_DEV_SIM_VERDE,
  MENSAGEM_F2_FORTIOS_EMPTY,
  MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT,
  MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA,
  MENSAGEM_F2_FORTIOS_LIVE_GO,
  MENSAGEM_F2_FORTIOS_NO_GO,
  MENSAGEM_F2_FORTIOS_PREPARED,
  MENSAGEM_F2_FORTIOS_SEM_SEGREDO,
  MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA,
  MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA,
  PASSOS_HUMANOS_F2_FORTIOS_LIVE,
  ROTULO_F2_FORTIOS_READYNESS,
  bloqueiosLiveConhecidosF2Fortios,
  ehEstadoF2FortiosAlerta,
  estadoCampanhaLiveBlockF2Fortios,
  estadoF2FortiosDeContexto,
  mensagemUxDevVsLiveF2Fortios,
  mensagemUxLiveBlockF2Fortios,
  operacaoTipadaDeclaradaNoContexto,
  rotuloCampanhaLiveBlockF2Fortios,
  vereditoPrepF2FortiosDeContexto,
  type F2FortiosLiveBlockCode,
  type F2FortiosReadinessState,
} from "@/lib/devices/f2-fortios-readiness.js";

export type F2FortiosReadinessPanelProps = {
  /** Sobrescreve o estado derivado. */
  estado?: F2FortiosReadinessState;
  f1RoPass?: boolean;
  hostIdentityTlsConfirmada?: boolean;
  aliasWritePresente?: boolean;
  sessaoF2Ativa?: boolean;
  operacaoTipo?: string | null;
  operacaoAlvos?: readonly string[];
  bloqueadoPorPolitica?: boolean;
  /** Código factual de bloqueio live (ex. PENDING_RO_CREDENTIAL_RESEED). */
  liveBlockCode?: F2FortiosLiveBlockCode | null;
  passosHumanosRestantes?: readonly string[];
  /** Dev/sim estruturalmente verdes — independente do live. */
  devSimReady?: boolean;
  /** Sessão F2 concluída (F2_PASS) — session done. */
  sessaoConcluida?: boolean;
  /** Sessão F2 abortada (F2_ABORTED). */
  sessaoAbortada?: boolean;
  /** Cleanup confirmado pós-sessão. */
  cleanupConfirmado?: boolean;
  /** Atualização de readiness em andamento. */
  carregando?: boolean;
  className?: string;
};

export function F2FortiosReadinessPanel({
  estado: estadoProp,
  f1RoPass = true,
  hostIdentityTlsConfirmada = true,
  aliasWritePresente = false,
  sessaoF2Ativa = false,
  operacaoTipo = null,
  operacaoAlvos = [],
  bloqueadoPorPolitica = false,
  liveBlockCode: liveBlockProp,
  passosHumanosRestantes: passosProp,
  devSimReady = true,
  sessaoConcluida = false,
  sessaoAbortada = false,
  cleanupConfirmado = false,
  carregando = false,
  className = "",
}: F2FortiosReadinessPanelProps) {
  const known = bloqueiosLiveConhecidosF2Fortios();
  const liveBlockCode =
    liveBlockProp !== undefined ? liveBlockProp : known.live.blockCode;
  const passosHumanos =
    passosProp ??
    (known.passos.length > 0 ? known.passos : PASSOS_HUMANOS_F2_FORTIOS_LIVE);

  const estado =
    estadoProp ??
    estadoF2FortiosDeContexto({
      f1RoPass,
      hostIdentityTlsConfirmada,
      aliasWritePresente,
      sessaoF2Ativa,
      operacaoTipo,
      operacaoAlvos,
      bloqueadoPorPolitica,
      liveBlockCode,
      passosHumanosRestantes: passosHumanos,
      devSimReady,
    });

  const vereditoPrep = vereditoPrepF2FortiosDeContexto({
    f1RoPass,
    hostIdentityTlsConfirmada,
    aliasWritePresente,
    sessaoF2Ativa,
    operacaoTipo,
    operacaoAlvos,
    bloqueadoPorPolitica,
  });

  const opDeclarada = operacaoTipadaDeclaradaNoContexto({
    operacaoTipo,
    operacaoAlvos,
  });

  const liveUx = mensagemUxDevVsLiveF2Fortios({
    devSimReady,
    liveBlockCode,
  });
  const liveBloqueada = liveUx.liveBloqueada;
  const goReal =
    !carregando &&
    !liveBloqueada &&
    liveUx.campanhaEstado === "ready_for_real_session";
  const liveBlockMsg = mensagemUxLiveBlockF2Fortios(liveBlockCode);
  const liveBlockRotulo = rotuloCampanhaLiveBlockF2Fortios(liveBlockCode);
  const campanhaEstado =
    liveUx.campanhaEstado ?? estadoCampanhaLiveBlockF2Fortios(liveBlockCode);
  const emptyHonesto =
    !carregando &&
    !sessaoConcluida &&
    !sessaoAbortada &&
    !cleanupConfirmado &&
    (estado === "awaiting_write_alias" ||
      estado === "awaiting_operation_definition" ||
      estado === "f2_not_started");
  const alertaPolitica = !carregando && ehEstadoF2FortiosAlerta(estado);
  const noGoVisivel = liveBloqueada && !sessaoConcluida && !sessaoAbortada;

  return (
    <section
      role="region"
      aria-label={`Readiness F2 FortiGate — ${F2_FORTIOS_UX_META.gateId}`}
      aria-busy={carregando ? true : undefined}
      aria-live="polite"
      aria-atomic="false"
      data-testid="f2-fortios-readiness-panel"
      data-f2-fortios-estado={estado}
      data-f2-fortios-veredito-prep={vereditoPrep}
      data-f2-fortios-gate={F2_FORTIOS_UX_META.gateId}
      data-f2-fortios-command-class={F2_FORTIOS_UX_META.commandClass}
      data-f2-fortios-op-preparada={
        F2_FORTIOS_UX_META.operacaoPreparada ? "true" : "false"
      }
      data-f2-fortios-live-block={liveBlockCode ?? ""}
      data-f2-fortios-campanha-estado={campanhaEstado ?? ""}
      data-f2-fortios-dev-sim-ready={devSimReady ? "true" : "false"}
      data-f2-fortios-live-go={goReal ? "true" : "false"}
      data-f2-fortios-no-go={noGoVisivel ? "true" : "false"}
      data-f2-fortios-carregando={carregando ? "true" : "false"}
      data-f2-fortios-gate-locked="true"
      data-f2-fortios-no-bypass="true"
      className={`mt-2 space-y-2 rounded border border-orange-700 bg-[var(--netops-bg)] p-3 text-sm text-[var(--netops-text)] ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="rounded bg-orange-100 px-2 py-0.5 font-mono text-xs text-orange-900 dark:bg-orange-950 dark:text-orange-100"
          data-testid="f2-fortios-gate-badge"
        >
          F2 · {F2_FORTIOS_UX_META.gateId}
        </span>
        <span
          className="font-medium text-orange-900 dark:text-orange-100"
          data-testid="f2-fortios-estado-rotulo"
        >
          {ROTULO_F2_FORTIOS_READYNESS[estado]}
        </span>
        <span
          className="rounded bg-[var(--netops-card)] px-2 py-0.5 font-mono text-xs text-[var(--netops-text)]"
          data-testid="f2-fortios-veredito-prep"
        >
          {vereditoPrep}
        </span>
        {liveBloqueada ? (
          <>
            <span
              className="rounded bg-red-100 px-2 py-0.5 font-mono text-xs text-red-900 dark:bg-red-950 dark:text-red-100"
              data-testid="f2-fortios-live-block-code"
              aria-label={`Bloqueio live: ${liveBlockCode}`}
            >
              {liveBlockCode}
            </span>
            {liveBlockRotulo ? (
              <span
                className="rounded bg-[var(--netops-card)] px-2 py-0.5 text-xs text-[var(--netops-warn)]"
                data-testid="f2-fortios-campanha-rotulo"
              >
                {liveBlockRotulo}
              </span>
            ) : null}
            <span
              className="rounded bg-red-100 px-2 py-0.5 font-mono text-xs text-red-900 dark:bg-red-950 dark:text-red-100"
              data-testid="f2-fortios-no-go-badge"
            >
              NO_GO_REAL_SESSION
            </span>
          </>
        ) : goReal ? (
          <span
            className="rounded bg-[var(--netops-card)] px-2 py-0.5 font-mono text-xs text-[var(--netops-accent-soft)]"
            data-testid="f2-fortios-live-go-badge"
            aria-label="Pré-voo GO_REAL_SESSION — ainda sem mutação automática"
          >
            GO_REAL_SESSION
          </span>
        ) : (
          <span
            className="rounded bg-[var(--netops-card)] px-2 py-0.5 text-xs text-[var(--netops-text)]"
            data-testid="f2-fortios-sem-go"
          >
            {carregando ? "Carregando pré-voo" : liveUx.rotulo}
          </span>
        )}
      </div>

      {carregando ? (
        <p
          className="text-[var(--netops-text)]"
          role="status"
          aria-live="polite"
          aria-busy="true"
          tabIndex={-1}
          data-testid="f2-fortios-carregando"
        >
          {MENSAGEM_F2_FORTIOS_CARREGANDO}
        </p>
      ) : (
        <p className="text-[var(--netops-text)]" data-testid="f2-fortios-acao">
          {ACAO_SUGERIDA_F2_FORTIOS[estado]}
        </p>
      )}

      <p
        className="text-xs text-[var(--netops-text)]"
        data-testid="f2-fortios-escopo-address-object"
      >
        {MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT}
      </p>

      {opDeclarada ? (
        <p
          className="text-xs text-[var(--netops-text)]"
          data-testid="f2-fortios-prepared"
        >
          {MENSAGEM_F2_FORTIOS_PREPARED}
        </p>
      ) : null}

      {emptyHonesto ? (
        <p
          className="text-xs text-[var(--netops-text)]"
          role="status"
          aria-live="polite"
          data-testid="f2-fortios-empty"
        >
          {MENSAGEM_F2_FORTIOS_EMPTY}
        </p>
      ) : null}

      {alertaPolitica ? (
        <p
          className="text-red-800 dark:text-red-100"
          role="alert"
          aria-live="assertive"
          data-testid="f2-fortios-bloqueio-politica"
        >
          {MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA}
        </p>
      ) : null}

      {liveBloqueada ? (
        <>
          <p
            className="text-xs text-[var(--netops-warn)]"
            role="alert"
            aria-live="assertive"
            data-testid="f2-fortios-live-bloqueada"
          >
            {MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA}
          </p>
          <p
            className="text-xs text-red-800 dark:text-red-100"
            role="alert"
            aria-live="assertive"
            data-testid="f2-fortios-no-go"
          >
            {MENSAGEM_F2_FORTIOS_NO_GO}
          </p>
          {liveBlockMsg ? (
            <p
              className="text-xs text-red-800 dark:text-red-100"
              role="alert"
              aria-live="assertive"
              id="f2-fortios-live-block-desc"
              data-testid="f2-fortios-campanha-live-block"
            >
              {liveBlockMsg}
            </p>
          ) : null}
        </>
      ) : goReal ? (
        <p
          className="text-xs text-[var(--netops-accent-soft)]"
          role="status"
          aria-live="polite"
          data-testid="f2-fortios-live-go"
        >
          {MENSAGEM_F2_FORTIOS_LIVE_GO}
        </p>
      ) : !carregando ? (
        <p
          className="text-xs text-[var(--netops-text)]"
          role="status"
          aria-live="polite"
          data-testid="f2-fortios-sem-go-msg"
        >
          {liveUx.mensagem}
        </p>
      ) : null}

      {devSimReady ? (
        <p
          className="text-xs text-[var(--netops-text)]"
          data-testid="f2-fortios-dev-sim-ready"
        >
          {MENSAGEM_F2_FORTIOS_DEV_SIM_VERDE}
        </p>
      ) : null}

      {sessaoConcluida ? (
        <p
          className="text-xs text-[var(--netops-accent-soft)]"
          role="status"
          aria-live="polite"
          data-testid="f2-fortios-sessao-concluida"
        >
          {MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA}
        </p>
      ) : null}

      {sessaoAbortada ? (
        <p
          className="text-xs text-red-800 dark:text-red-100"
          role="alert"
          aria-live="assertive"
          data-testid="f2-fortios-sessao-abortada"
        >
          {MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA}
        </p>
      ) : null}

      {cleanupConfirmado ? (
        <p
          className="text-xs text-[var(--netops-accent-soft)]"
          role="status"
          aria-live="polite"
          data-testid="f2-fortios-cleanup-confirmado"
        >
          {MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO}
        </p>
      ) : null}

      <ul
        className="list-inside list-disc text-[var(--netops-text)]"
        aria-label="Checklist de prep F2 FortiGate"
        data-testid="f2-fortios-checklist"
      >
        <li>F1 RO: {f1RoPass ? "concluída" : "pendente"}</li>
        <li>
          Host identity TLS:{" "}
          {hostIdentityTlsConfirmada ? "confirmada" : "pendente"}
        </li>
        <li>
          Alias WRITE ({F2_FORTIOS_UX_META.aliasWrite}):{" "}
          {aliasWritePresente ? "metadata presente" : "pendente"}
        </li>
        <li>
          Sessão F2:{" "}
          {sessaoAbortada
            ? "abortada (F2_ABORTED)"
            : sessaoConcluida
              ? "concluída (F2_PASS)"
              : sessaoF2Ativa
                ? "ativa (inesperado no prep)"
                : "não iniciada"}
        </li>
        <li data-testid="f2-fortios-operacao-tipada">
          Operação tipada ({F2_FORTIOS_UX_META.commandClass}):{" "}
          {opDeclarada
            ? "PREPARED (params de sessão pendentes)"
            : "ainda não definida"}
        </li>
        <li data-testid="f2-fortios-live-status">
          Pré-voo live:{" "}
          {liveBloqueada
            ? `NO_GO (${liveBlockCode}${liveBlockRotulo ? ` · ${liveBlockRotulo}` : ""})`
            : "GO — ready for real session"}
        </li>
      </ul>

      {liveBloqueada && passosHumanos.length > 0 ? (
        <div data-testid="f2-fortios-passos-humanos">
          <p
            className="font-medium text-[var(--netops-text)]"
            id="f2-fortios-passos-titulo"
          >
            Passos humanos restantes (mínimo)
          </p>
          <ol
            className="mt-1 list-inside list-decimal text-[var(--netops-text)]"
            aria-labelledby="f2-fortios-passos-titulo"
          >
            {passosHumanos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </div>
      ) : null}

      {/* Sem botão de execução nem contorno de gate — prep/governança apenas. */}

      <p
        className="text-xs text-[var(--netops-text)]"
        data-testid="f2-fortios-sem-segredo"
      >
        {MENSAGEM_F2_FORTIOS_SEM_SEGREDO}
      </p>
    </section>
  );
}
