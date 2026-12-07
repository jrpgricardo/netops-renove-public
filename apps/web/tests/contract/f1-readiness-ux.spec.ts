/**
 * Contrato de presença — UX de readiness F1 (CML / FortiGate) + RBAC.
 *
 * E2E Playwright completo exige Testcontainers + build de produção.
 * Este contrato + unitários cobrem a fatia até sessão lab / simuladores.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MATRIX } from "@netops/contracts";
import { F1_RBAC_ACTIONS } from "@/lib/devices/f1-readiness.js";

describe("presença UX readiness F1", () => {
  const web = process.cwd();

  it("lib f1-readiness e painel componente existem", () => {
    expect(existsSync(join(web, "lib/devices/f1-readiness.ts"))).toBe(true);
    expect(existsSync(join(web, "components/devices/f1-readiness-panel.tsx"))).toBe(
      true,
    );
    expect(existsSync(join(web, "tests/e2e/f1-readiness.spec.ts"))).toBe(true);
  });

  it("lib distingue cml_controller, ios_xe_node e fortigate_appliance", () => {
    const fonte = readFileSync(join(web, "lib/devices/f1-readiness.ts"), "utf8");
    expect(fonte).toMatch(/cml_controller/);
    expect(fonte).toMatch(/ios_xe_node/);
    expect(fonte).toMatch(/fortigate_appliance/);
    expect(fonte).toMatch(/MENSAGEM_F1_AUTH_FAILURE/);
    expect(fonte).toMatch(/MENSAGEM_F1_SESSAO_NAO_AUTORIZADA/);
    expect(fonte).toMatch(/labKindDePlataforma/);
    expect(fonte).toMatch(/credential_pending/);
    expect(fonte).toMatch(/destination_pending/);
    expect(fonte).toMatch(/host_identity_pending/);
    expect(fonte).toMatch(/discovery_partial/);
    expect(fonte).toMatch(/blocked_by_policy/);
    expect(fonte).toMatch(/cleanup_done/);
    expect(fonte).toMatch(/read_failed/);
    expect(fonte).toMatch(/estadoF1DeContexto/);
    expect(fonte).toMatch(/textoF1VazaSegredo/);
    expect(fonte).toMatch(/F1_RBAC_ACTIONS/);
    expect(fonte).toMatch(/MENSAGEM_F1_VEREDITO_TECNICO/);
    expect(fonte).toMatch(/MENSAGEM_F1_CARREGANDO/);
    expect(fonte).toMatch(/MENSAGEM_F1_EMPTY/);
    // Controller ≠ nó: mapeamento explícito de plataformas distintas.
    expect(fonte).toMatch(/\bcml\s*:\s*["']cml_controller["']/);
    expect(fonte).toMatch(/["']ios-xe["']\s*:\s*["']ios_xe_node["']/);
  });

  it("worker iosxe F1: RO show version, anti-TOFU e sem JWT CML", () => {
    const workerRoot = join(web, "..", "worker");
    const iosxe = readFileSync(
      join(workerRoot, "netops_worker/devices/iosxe.py"),
      "utf8",
    );
    expect(iosxe).toMatch(/RO_DISCOVERY_COMMAND\s*=\s*["']show version["']/);
    expect(iosxe).toMatch(/host_identity_pending/);
    expect(iosxe).toMatch(/method_incompatible/);
    expect(iosxe).toMatch(/iosxe_node/);
    expect(iosxe.toLowerCase()).not.toMatch(/configure terminal/);
    expect(iosxe).not.toMatch(/\bBearer\b/);
    expect(iosxe).not.toMatch(/from netops_worker\.devices\.cml/);
    expect(
      existsSync(join(workerRoot, "tests/test_iosxe.py")),
    ).toBe(true);
  });

  it("painel de dispositivos consome F1ReadinessPanel com contexto", () => {
    const painel = readFileSync(
      join(web, "app/(org)/dispositivos/dispositivos-painel.tsx"),
      "utf8",
    );
    expect(painel).toMatch(/F1ReadinessPanel/);
    expect(painel).toMatch(/labKindDePlataforma/);
    expect(painel).toMatch(/temCredencialRo/);
    expect(painel).toMatch(/destinoCompleto/);
    // F2 Forti prep: painel distinto, sem mutação / sem segredo.
    expect(painel).toMatch(/F2FortiosReadinessPanel/);
    expect(painel).toMatch(/fortigate_appliance/);
  });

  it("matriz RBAC declara ações F1 (credential/destination/device/host_identity)", () => {
    for (const action of F1_RBAC_ACTIONS) {
      expect(MATRIX[action], action).toBeDefined();
      expect(MATRIX[action].size).toBeGreaterThan(0);
    }
    // destination.manage só admin_plataforma — engenheiro lê, não gerencia
    expect(MATRIX["destination.manage"].has("admin_plataforma")).toBe(true);
    expect(MATRIX["destination.manage"].has("engenheiro")).toBe(false);
    expect(MATRIX["destination.read"].has("engenheiro")).toBe(true);
  });
});
