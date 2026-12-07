/**
 * Contrato — campanha UX readiness (copy/estados F1/F2 + feature-set).
 * Sem Playwright / sem .81.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LAB_READINESS_CAMPAIGN_STATES,
  MENSAGEM_LAB_READINESS_CAMPAIGN,
  ROTULO_LAB_READINESS_CAMPAIGN,
  textoCampanhaVazaSegredo,
} from "@/lib/devices/lab-readiness-campaign-copy.js";
import { F1_READYNESS_STATES } from "@/lib/devices/f1-readiness.js";

describe("contrato campanha UX readiness", () => {
  const web = process.cwd();

  it("módulo de copy e painéis existem", () => {
    expect(
      existsSync(join(web, "lib/devices/lab-readiness-campaign-copy.ts")),
    ).toBe(true);
    expect(existsSync(join(web, "components/devices/f1-readiness-panel.tsx"))).toBe(
      true,
    );
    expect(
      existsSync(join(web, "components/devices/f2-fortios-readiness-panel.tsx")),
    ).toBe(true);
  });

  it("F1 painel expõe feature-set IOS-XE e session/cleanup campanha", () => {
    const fonte = readFileSync(
      join(web, "components/devices/f1-readiness-panel.tsx"),
      "utf8",
    );
    expect(fonte).toMatch(/avaliarCopyFeatureSetCampanha/);
    expect(fonte).toMatch(/data-testid="f1-feature-set"/);
    expect(fonte).toMatch(/data-testid="f1-campanha-sessao-cleanup"/);
    expect(fonte).toMatch(/data-testid="f1-carregando"/);
    expect(fonte).toMatch(/data-testid="f1-empty"/);
    expect(fonte).toMatch(/role="alert"/);
    expect(fonte).toMatch(/cleanup_done/);
    expect(fonte).toMatch(/ROTULO_F1_READYNESS\.read_complete/);
    expect(fonte).not.toMatch(/session_done/);
    expect(fonte).not.toMatch(/F2_PASS/);
    expect(fonte).not.toMatch(/Authorization:\s*Bearer/i);
    expect(fonte).not.toMatch(/\beyJ[A-Za-z0-9_-]{10,}\./);
  });

  it("F2 painel distingue live bloqueada vs GO, vault/SoD/janela e PRECHECK_*", () => {
    const fonte = readFileSync(
      join(web, "components/devices/f2-fortios-readiness-panel.tsx"),
      "utf8",
    );
    expect(fonte).toMatch(/mensagemUxDevVsLiveF2Fortios/);
    expect(fonte).toMatch(/mensagemUxLiveBlockF2Fortios/);
    expect(fonte).toMatch(/estadoCampanhaLiveBlockF2Fortios/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_LIVE_GO/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_NO_GO/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_PREPARED/);
    expect(fonte).toMatch(/MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA/);
    expect(fonte).toMatch(/f2-fortios-campanha-live-block/);
    expect(fonte).toMatch(/f2-fortios-campanha-rotulo/);
    expect(fonte).toMatch(/data-f2-fortios-campanha-estado/);
    expect(fonte).toMatch(/data-f2-fortios-gate-locked="true"/);
    expect(fonte).toMatch(/f2-fortios-live-go/);
    expect(fonte).toMatch(/f2-fortios-no-go/);
    expect(fonte).toMatch(/f2-fortios-sessao-concluida/);
    expect(fonte).toMatch(/f2-fortios-sessao-abortada/);
    expect(fonte).toMatch(/f2-fortios-cleanup-confirmado/);
    expect(fonte).toMatch(/f2-fortios-carregando/);
    expect(fonte).toMatch(/f2-fortios-empty/);
    expect(fonte).toMatch(/role="alert"/);
    expect(fonte).toMatch(/aria-busy/);
    expect(fonte).not.toMatch(/onClick.*execut/i);
    expect(fonte).not.toMatch(/forceGo|pularPréVoo|skipPrecheck|overrideGate/i);
    expect(fonte.toLowerCase()).not.toMatch(/bearer\s+[a-z0-9]/);
  });

  it("inventário passa tags ao F1 para feature-set", () => {
    const painel = readFileSync(
      join(web, "app/(org)/dispositivos/dispositivos-painel.tsx"),
      "utf8",
    );
    expect(painel).toMatch(/tags=\{d\.tags\}/);
    expect(painel).toMatch(/carregando=\{validandoId === d\.id\}/);
  });

  it("F1 inclui read_failed e cleanup_done no vocabulário de UI", () => {
    expect(F1_READYNESS_STATES).toContain("cleanup_done");
    expect(F1_READYNESS_STATES).toContain("read_failed");
    const lib = readFileSync(join(web, "lib/devices/f1-readiness.ts"), "utf8");
    expect(lib).toMatch(/cleanup_confirmed:\s*["']cleanup_done["']/);
    expect(lib).toMatch(/read_failed/);
    expect(lib).toMatch(/MENSAGEM_F1_VEREDITO_TECNICO/);
  });

  it("estados de campanha (incl. PRECHECK_* / SC-FTG-W) não vazam segredo", () => {
    for (const s of LAB_READINESS_CAMPAIGN_STATES) {
      expect(textoCampanhaVazaSegredo(ROTULO_LAB_READINESS_CAMPAIGN[s])).toBe(
        false,
      );
      expect(textoCampanhaVazaSegredo(MENSAGEM_LAB_READINESS_CAMPAIGN[s])).toBe(
        false,
      );
    }
    expect(LAB_READINESS_CAMPAIGN_STATES).toEqual(
      expect.arrayContaining([
        "prepared",
        "precheck_pass",
        "no_go_real_session",
        "session_aborted",
        "vault_unavailable",
        "session_expired",
        "playbook_hash_diverge",
        "host_identity_drift",
      ]),
    );
    const copy = readFileSync(
      join(web, "lib/devices/lab-readiness-campaign-copy.ts"),
      "utf8",
    );
    expect(copy).toMatch(/PRECHECK_RO_VAULT_UNAVAILABLE/);
    expect(copy).toMatch(/PRECHECK_SESSION_EXPIRED/);
    expect(copy).toMatch(/PRECHECK_PLAYBOOK_HASH_DIVERGE/);
    expect(copy).toMatch(/NO_GO_REAL_SESSION/);
    expect(copy).toMatch(/F2_PASS/);
    expect(copy).toMatch(/F2_ABORTED/);
    expect(copy).toMatch(/SC_FTG_W_UX_CODIGOS_OBRIGATORIOS/);
    const readiness = readFileSync(
      join(web, "lib/devices/f2-fortios-readiness.ts"),
      "utf8",
    );
    expect(readiness).toMatch(/F2_FORTIOS_PRECHECK_UX_CODES/);
    expect(readiness).toMatch(/inventarioLiveBlockTemCopyCampanha/);
    expect(readiness).toMatch(/inventarioScFtgWUxCompleto/);
  });
});
