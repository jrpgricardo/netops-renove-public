/**
 * UX F1 — painel de readiness CML/Forti no inventário de dispositivos.
 *
 * Sem jsdom: leitura estática da fonte (padrão D-B-08 / planos-ui).
 * E2E Playwright: `tests/e2e/f1-readiness.spec.ts` (Testcontainers + next start).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACAO_SUGERIDA_F1,
  F1_READYNESS_STATES,
  MENSAGEM_F1_AUTH_FAILURE,
  MENSAGEM_F1_SESSAO_NAO_AUTORIZADA,
  ROTULO_F1_LAB,
  ROTULO_F1_READYNESS,
  copyF1SugereEscrita,
  textoF1VazaSegredo,
} from "@/lib/devices/f1-readiness.js";

const RAIZ = join(import.meta.dirname, "../..");
const painel = readFileSync(
  join(RAIZ, "app/(org)/dispositivos/dispositivos-painel.tsx"),
  "utf8",
);
const componente = readFileSync(
  join(RAIZ, "components/devices/f1-readiness-panel.tsx"),
  "utf8",
);
const lib = readFileSync(join(RAIZ, "lib/devices/f1-readiness.ts"), "utf8");
const page = readFileSync(join(RAIZ, "app/(org)/dispositivos/page.tsx"), "utf8");

describe("UX F1 — integração no painel de dispositivos", () => {
  it("painel importa F1ReadinessPanel e labKindDePlataforma", () => {
    expect(painel).toMatch(/F1ReadinessPanel/);
    expect(painel).toMatch(/labKindDePlataforma/);
    expect(painel).toMatch(/mensagemF1DeVeredito/);
    expect(painel).toMatch(/@\/components\/devices\/f1-readiness-panel/);
  });

  it("painel renderiza readiness só para alvos F1 com contexto de credencial/destino", () => {
    expect(painel).toMatch(/labKindDePlataforma\(d\.platformId\)/);
    expect(painel).toMatch(/<F1ReadinessPanel/);
    expect(painel).toMatch(/ultimoVeredito/);
    expect(painel).toMatch(/discoveryPartial=\{discoveryPartial\}/);
    expect(painel).toMatch(/temCredencialRo=\{temCredencialRo\}/);
    expect(painel).toMatch(/destinoCompleto=\{destinoCompleto\}/);
    // O1: flag canônica discovery.partial — não truthiness de limitacaoColeta
    expect(painel).toMatch(/descobertas\[d\.id\]\?\.partial/);
  });

  it("validate F1 usa mensagem sanitizada (auth_failure sem detalhe)", () => {
    expect(painel).toMatch(
      /mensagemF1DeVeredito\(body\.verdict,\s*labF1,\s*\{\s*discoveryPartial\s*\}\)/,
    );
  });

  it("não sugere AWX, WRITE nem allowlist apply no fluxo F1 do painel", () => {
    const trechoF1 = painel.includes("F1ReadinessPanel");
    expect(trechoF1).toBe(true);
    expect(painel).not.toMatch(/launch\s+AWX|aplicar\s+allowlist|credencial\s+WRITE/i);
    expect(componente).not.toMatch(/launch\s+AWX|aplicar\s+allowlist|SC-119|SC-134\b/);
  });

  it("página de dispositivos resolve RBAC F1 (create/read/validate/confirm)", () => {
    expect(page).toMatch(/device\.read/);
    expect(page).toMatch(/device\.create/);
    expect(page).toMatch(/device\.validate/);
    expect(page).toMatch(/device\.host_identity\.confirm/);
    expect(page).toMatch(/credential\.read/);
    expect(page).not.toMatch(/awx\.launch|credential\.write/i);
  });
});

describe("UX F1 — componente acessível", () => {
  it("expõe region, aria-label e data-f1-lab / data-f1-estado", () => {
    expect(componente).toMatch(/role="region"/);
    expect(componente).toMatch(/aria-label=\{`Readiness F1/);
    expect(componente).toMatch(/aria-live="polite"/);
    expect(componente).toMatch(/aria-busy=\{carregando/);
    expect(componente).toMatch(/data-f1-lab=\{lab\}/);
    expect(componente).toMatch(/data-f1-estado=\{estado\}/);
    expect(componente).toMatch(/data-testid="f1-readiness-panel"/);
    expect(componente).toMatch(/discoveryPartial/);
    expect(componente).toMatch(/estadoF1DeContexto/);
    expect(componente).toMatch(/temCredencialRo/);
    expect(componente).toMatch(/destinoCompleto/);
    expect(componente).toMatch(/sessaoAutorizada/);
    expect(componente).toMatch(/f1-sessao-nao-autorizada/);
    expect(componente).toMatch(/f1-feature-set/);
    expect(componente).toMatch(/avaliarCopyFeatureSetCampanha/);
    expect(componente).toMatch(/data-testid="f1-carregando"/);
    expect(componente).toMatch(/data-testid="f1-empty"/);
    expect(componente).toMatch(/data-testid="f1-veredito-tecnico"/);
    expect(componente).toMatch(/role="alert"/);
    expect(componente).toMatch(/aria-live="assertive"/);
  });

  it("auth_failure usa mensagem uniforme sem token", () => {
    expect(componente).toMatch(/MENSAGEM_F1_AUTH_FAILURE/);
    expect(componente).toMatch(/data-testid="f1-auth-failure"/);
    expect(lib).toMatch(/nunca detalhe de token/i);
  });

  it("separa visualmente os três labs com tom + rótulo textual", () => {
    expect(componente).toMatch(/TOM_VISUAL_F1_LAB/);
    expect(componente).toMatch(/ROTULO_F1_LAB/);
    expect(componente).toMatch(/DESCRICAO_F1_LAB/);
    expect(componente).toMatch(/mensagemF1BloqueioEscrita/);
  });

  it("painel de dispositivos passa carregando na validação", () => {
    expect(painel).toMatch(/carregando=\{validandoId === d\.id\}/);
  });
});

describe("UX F1 — sanitização de copy (DOM)", () => {
  it("rótulos, ações e mensagens F1 não contêm Authorization/JWT/Bearer", () => {
    for (const estado of F1_READYNESS_STATES) {
      expect(textoF1VazaSegredo(ROTULO_F1_READYNESS[estado])).toBe(false);
      expect(textoF1VazaSegredo(ACAO_SUGERIDA_F1[estado])).toBe(false);
      expect(copyF1SugereEscrita(ACAO_SUGERIDA_F1[estado])).toBe(false);
    }
    for (const lab of Object.values(ROTULO_F1_LAB)) {
      expect(textoF1VazaSegredo(lab)).toBe(false);
    }
    expect(textoF1VazaSegredo(MENSAGEM_F1_AUTH_FAILURE)).toBe(false);
    expect(textoF1VazaSegredo(MENSAGEM_F1_SESSAO_NAO_AUTORIZADA)).toBe(false);
    // Fontes do painel/componente/lib não embutem headers de auth
    for (const src of [painel, componente, lib]) {
      expect(src).not.toMatch(/Authorization:\s*Bearer/i);
      expect(src).not.toMatch(/\beyJ[A-Za-z0-9_-]{10,}\./);
    }
  });
});
