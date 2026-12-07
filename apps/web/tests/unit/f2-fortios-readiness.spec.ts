import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  F2_FORTIOS_ADDRESS_OBJECT_PREPARED,
  F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
  F2_FORTIOS_EXECUTION_VERDICT,
  F2_FORTIOS_OPERATION_PREPARED,
  F2_FORTIOS_PRECHECK_UX_CODES,
  F2_FORTIOS_UX_META,
  MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA,
  MENSAGEM_F2_FORTIOS_CARREGANDO,
  MENSAGEM_F2_FORTIOS_EMPTY,
  MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT,
  MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA,
  MENSAGEM_F2_FORTIOS_NO_GO,
  MENSAGEM_F2_FORTIOS_PASSOS_HUMANOS_RESTANTES,
  MENSAGEM_F2_FORTIOS_PREPARED,
  MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA,
  ROTULO_F2_FORTIOS_READYNESS,
  contextoF2FortiosAddressObjectPrep,
  ehEstadoF2FortiosAlerta,
  estadoCampanhaLiveBlockF2Fortios,
  estadoF2FortiosDeContexto,
  execucaoBloqueadaSemOpOuAlias,
  inventarioLiveBlockTemCopyCampanha,
  inventarioScFtgWUxCompleto,
  mensagemUxCodigoScFtgW,
  mensagemUxDevVsLiveF2Fortios,
  mensagemUxLiveBlockF2Fortios,
  operacaoTipadaDeclaradaNoContexto,
  rotuloCampanhaLiveBlockF2Fortios,
  vereditoPrepF2FortiosDeContexto,
} from "@/lib/devices/f2-fortios-readiness.js";

describe("f2-fortios-readiness UX", () => {
  it("módulo e painel existem", () => {
    const web = process.cwd();
    expect(existsSync(join(web, "lib/devices/f2-fortios-readiness.ts"))).toBe(
      true,
    );
    expect(
      existsSync(join(web, "components/devices/f2-fortios-readiness-panel.tsx")),
    ).toBe(true);
  });

  it("address_object PREPARED e token documental (não id de appliance)", () => {
    expect(F2_FORTIOS_ADDRESS_OBJECT_PREPARED).toBe(true);
    expect(F2_FORTIOS_OPERATION_PREPARED).toBe(true);
    expect(F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT).toBe("address_object");
    expect(F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC).toBe("session_params_required");
    expect(F2_FORTIOS_UX_META.commandClass).toBe("address_object");
    expect(F2_FORTIOS_UX_META.operacaoPreparada).toBe(true);
  });

  it("estado awaiting_operation_definition com F1 ok e op Unknown", () => {
    const e = estadoF2FortiosDeContexto({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: false,
      sessaoF2Ativa: false,
      operacaoTipo: null,
      operacaoAlvos: [],
    });
    expect(e).toBe("awaiting_operation_definition");
    expect(ROTULO_F2_FORTIOS_READYNESS[e]).toMatch(/não definida/i);
  });

  it("primário awaiting_write_alias / PENDING_WRITE_CREDENTIAL quando WRITE ausente", () => {
    const ctx = contextoF2FortiosAddressObjectPrep({
      aliasWritePresente: false,
    });
    expect(ctx.operacaoTipo).toBe("address_object");
    expect(ctx.operacaoAlvos).toEqual(["session_params_required"]);
    expect(operacaoTipadaDeclaradaNoContexto(ctx)).toBe(true);
    expect(estadoF2FortiosDeContexto(ctx)).toBe("awaiting_write_alias");
    expect(vereditoPrepF2FortiosDeContexto(ctx)).toBe(
      "PENDING_WRITE_CREDENTIAL",
    );
  });

  it("PRECHECK_READY quando gates técnicos verdes (ainda sem execução)", () => {
    const ctx = contextoF2FortiosAddressObjectPrep({
      aliasWritePresente: true,
    });
    expect(estadoF2FortiosDeContexto(ctx)).toBe("ready_for_f2_precheck");
    expect(vereditoPrepF2FortiosDeContexto(ctx)).toBe("PRECHECK_READY");
    expect(execucaoBloqueadaSemOpOuAlias(ctx)).toBe(true);
  });

  it("nunca READY_FOR_EXECUTION se operação ou alias desconhecidos", () => {
    expect(
      execucaoBloqueadaSemOpOuAlias({
        operacaoTipo: null,
        aliasWritePresente: false,
        sessaoF2Ativa: false,
      }),
    ).toBe(true);
    expect(F2_FORTIOS_EXECUTION_VERDICT).toBe("READY_FOR_EXECUTION");
  });

  it("address_object sozinho (sem alvos) ainda é definido quando PREPARED", () => {
    expect(
      operacaoTipadaDeclaradaNoContexto({
        operacaoTipo: "address_object",
        operacaoAlvos: [],
      }),
    ).toBe(true);
    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: true,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: false,
        sessaoF2Ativa: false,
        operacaoTipo: "address_object",
        operacaoAlvos: [],
      }),
    ).toBe("awaiting_write_alias");
  });

  it("mapeia WRITE ausente, ready, blocked e sessão inesperada", () => {
    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: true,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: false,
        sessaoF2Ativa: false,
        operacaoTipo: "address_object",
        operacaoAlvos: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      }),
    ).toBe("awaiting_write_alias");

    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: true,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: true,
        sessaoF2Ativa: false,
        operacaoTipo: "address_object",
        operacaoAlvos: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      }),
    ).toBe("ready_for_f2_precheck");

    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: false,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: false,
        sessaoF2Ativa: false,
        operacaoTipo: null,
        operacaoAlvos: [],
      }),
    ).toBe("blocked_by_policy");

    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: true,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: true,
        sessaoF2Ativa: true,
        operacaoTipo: "address_object",
        operacaoAlvos: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      }),
    ).toBe("awaiting_f2_session");

    expect(
      estadoF2FortiosDeContexto({
        f1RoPass: true,
        hostIdentityTlsConfirmada: true,
        aliasWritePresente: false,
        sessaoF2Ativa: false,
        operacaoTipo: null,
        operacaoAlvos: [],
        bloqueadoPorPolitica: true,
      }),
    ).toBe("blocked_by_policy");
  });

  it("painel declara escopo address_object, sem segredo e sem execute", () => {
    const fonte = readFileSync(
      join(process.cwd(), "components/devices/f2-fortios-readiness-panel.tsx"),
      "utf8",
    );
    expect(fonte.toLowerCase()).not.toMatch(/bearer/);
    expect(fonte).not.toMatch(/eyJ/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_SEM_SEGREDO/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_LIVE_GO/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_NO_GO/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_PREPARED/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA/);
    expect(fonte).toMatch(/f2-fortios-passos-humanos/);
    expect(fonte).toMatch(/f2-fortios-live-block-code/);
    expect(fonte).toMatch(/f2-fortios-campanha-live-block/);
    expect(fonte).toMatch(/f2-fortios-campanha-rotulo/);
    expect(fonte).toMatch(/data-f2-fortios-campanha-estado/);
    expect(fonte).toMatch(/data-f2-fortios-gate-locked="true"/);
    expect(fonte).toMatch(/data-f2-fortios-no-bypass="true"/);
    expect(fonte).toMatch(/aria-live="polite"/);
    expect(fonte).toMatch(/aria-busy=\{carregando/);
    expect(fonte).toMatch(/data-testid="f2-fortios-carregando"/);
    expect(fonte).toMatch(/data-testid="f2-fortios-empty"/);
    expect(fonte).toMatch(/data-testid="f2-fortios-bloqueio-politica"/);
    expect(fonte).toMatch(/data-testid="f2-fortios-no-go"/);
    expect(fonte).toMatch(/data-testid="f2-fortios-sessao-abortada"/);
    expect(fonte).toMatch(/aria-label="Checklist de prep F2 FortiGate"/);
    expect(fonte).toMatch(/role="alert"/);
    expect(fonte).toMatch(/aria-live="assertive"/);
    expect(fonte).not.toMatch(/onClick.*execut/i);
    expect(fonte).not.toMatch(/forceGo|pularPréVoo|skipPrecheck|overrideGate/i);
    expect(fonte).toMatch(/vereditoPrepF2FortiosDeContexto/);
    expect(fonte).toMatch(/f2-fortios-veredito-prep/);
    expect(MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT).toMatch(/Não altera policy/i);
    expect(MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT).toMatch(/VDOM/i);
    expect(MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA).toMatch(/bloqueada/i);
    expect(MENSAGEM_F2_FORTIOS_NO_GO).toMatch(/NO_GO_REAL_SESSION/i);
    expect(MENSAGEM_F2_FORTIOS_PREPARED).toMatch(/PREPARED/i);
    expect(MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA).toMatch(/F2_ABORTED/i);
    expect(MENSAGEM_F2_FORTIOS_PASSOS_HUMANOS_RESTANTES.length).toBeGreaterThan(0);
    expect(inventarioScFtgWUxCompleto()).toBe(true);
    expect(mensagemUxCodigoScFtgW("F2_PASS")).toMatch(/F2_PASS/i);
  });

  it("copy empty/loading/bloqueio não vaza segredo", () => {
    expect(MENSAGEM_F2_FORTIOS_CARREGANDO).toMatch(/Atualizando readiness F2/i);
    expect(MENSAGEM_F2_FORTIOS_EMPTY).toMatch(/Prep F2 ainda incompleto/i);
    expect(MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA).toMatch(/política F2/i);
    expect(ehEstadoF2FortiosAlerta("blocked_by_policy")).toBe(true);
    expect(ehEstadoF2FortiosAlerta("awaiting_write_alias")).toBe(false);
    for (const m of [
      MENSAGEM_F2_FORTIOS_CARREGANDO,
      MENSAGEM_F2_FORTIOS_EMPTY,
      MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA,
    ]) {
      expect(m.toLowerCase()).not.toMatch(/bearer |authorization:|eyj/);
    }
  });

  it("D3 — PRECHECK_* e correlatos têm copy/estado de campanha honestos", () => {
    expect(inventarioLiveBlockTemCopyCampanha()).toBe(true);
    expect(F2_FORTIOS_PRECHECK_UX_CODES).toEqual(
      expect.arrayContaining([
        "PRECHECK_PLAYBOOK_HASH_DIVERGE",
        "PRECHECK_RO_VAULT_UNAVAILABLE",
        "PRECHECK_SESSION_EXPIRED",
      ]),
    );
    const casos: ReadonlyArray<{
      code: Parameters<typeof mensagemUxLiveBlockF2Fortios>[0];
      estado: string;
      re: RegExp;
    }> = [
      {
        code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
        estado: "playbook_hash_diverge",
        re: /content_hash|hash/i,
      },
      {
        code: "PRECHECK_RO_VAULT_UNAVAILABLE",
        estado: "vault_unavailable",
        re: /OpenBao|cofre/i,
      },
      {
        code: "PRECHECK_SESSION_EXPIRED",
        estado: "session_expired",
        re: /expir/i,
      },
      {
        code: "PRECHECK_HOST_IDENTITY_DRIFT",
        estado: "host_identity_drift",
        re: /TLS|anti-TOFU/i,
      },
      {
        code: "PRECHECK_OBJECT_CONFLICT",
        estado: "object_conflict",
        re: /objeto|policy/i,
      },
      {
        code: "PRECHECK_CONNECTIVITY_FAIL",
        estado: "connectivity_fail",
        re: /TCP|conectividad/i,
      },
      {
        code: "PENDING_HW_HOMOLOGATION",
        estado: "hw_homologation_pending",
        re: /homolog/i,
      },
    ];
    for (const c of casos) {
      expect(estadoCampanhaLiveBlockF2Fortios(c.code)).toBe(c.estado);
      expect(mensagemUxLiveBlockF2Fortios(c.code)).toMatch(c.re);
      expect(rotuloCampanhaLiveBlockF2Fortios(c.code)?.length).toBeGreaterThan(
        8,
      );
      const ux = mensagemUxDevVsLiveF2Fortios({
        devSimReady: true,
        liveBlockCode: c.code,
      });
      expect(ux.liveBloqueada).toBe(true);
      expect(ux.campanhaEstado).toBe(c.estado);
      expect(ux.mensagem).toMatch(c.re);
    }
  });
});
