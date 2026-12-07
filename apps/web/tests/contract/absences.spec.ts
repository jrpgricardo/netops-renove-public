import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MATRIX, NONEXISTENT_ACTIONS, ACTIONS } from "@netops/contracts";
import { ALLOWED_FIELDS } from "../../lib/audit/redact.js";

const ROOT = join(import.meta.dirname, "../..");
const CONTRACTS = join(ROOT, "../../packages/contracts");

/**
 * T058 · Ausências declaradas (FR-014, FR-024, FR-040, SR-007).
 *
 * Este teste verifica o que **não existe**, que é a parte difícil de garantir:
 * uma rota nova nasce silenciosamente, e a proibição só vale enquanto alguém
 * lembra dela. Aqui ela passa a falhar o build.
 */
function routeFiles(): string[] {
  const appDir = join(ROOT, "app");
  if (!existsSync(appDir)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "route.ts") out.push(p);
    }
  };
  walk(appDir);
  return out;
}

describe("ausências declaradas do Incremento 1A.1", () => {
  it("nenhuma ação inexistente aparece na matriz de permissão", () => {
    for (const action of NONEXISTENT_ACTIONS) {
      expect(action in MATRIX, `${action} não pode existir`).toBe(false);
    }
  });

  it("nenhuma rota expõe leitura de valor de credencial (SR-007, SR-008)", () => {
    const proibido = /reveal|unseal|plaintext|\bgetSecretValue\b|readSecretValue/i;
    for (const f of routeFiles()) {
      expect(proibido.test(readFileSync(f, "utf8")), `${f} sugere leitura de segredo`).toBe(false);
    }
  });

  it("nenhuma rota altera ou descarta auditoria (FR-014, FR-016)", () => {
    for (const f of routeFiles()) {
      if (!f.includes("audit")) continue;
      const src = readFileSync(f, "utf8");
      for (const verbo of ["PUT", "PATCH", "DELETE"]) {
        expect(
          new RegExp(`export\\s+(async\\s+)?function\\s+${verbo}\\b`).test(src),
          `${f} exporta ${verbo} sobre auditoria`,
        ).toBe(false);
      }
    }
  });

  it("rotas de destinos autorizados existem e não leem segredo", () => {
    const destinos = routeFiles().filter((f) => /authorized-destinations|destinations?|allowlist/i.test(f));
    expect(destinos.length).toBeGreaterThan(0);
    for (const f of destinos) {
      const src = readFileSync(f, "utf8");
      expect(/readSecret|getValue|secret\/data/i.test(src), `${f} lê valor`).toBe(false);
    }
  });

  it("as rotas de conector são as do 1B, e nenhuma resolve valor de segredo", () => {
    // `preflight` SAIU desta lista em 2026-08-29 e `connector` saiu em
    // 2026-08-30, pela MESMA razão: chegado o incremento que os entrega, a rota
    // deixa de ser antecipação e passa a ser entrega. Manter a proibição faria
    // um gate do incremento anterior barrar o incremento corrente.
    //
    // O que substitui a proibição não é nada: é a garantia. As rotas existem, e
    // o que precisa continuar valendo é que nenhuma delas devolva o valor de uma
    // credencial (ADR-0016). A ausência específica do 1B — sincronização,
    // importação, backup — é verificada em `connector-absences.spec.ts`.
    const conectores = routeFiles().filter((f) => /connector|conector/i.test(f));
    expect(conectores.length).toBeGreaterThan(0);

    for (const f of conectores) {
      const fonte = readFileSync(f, "utf8");
      // A ponte é o caminho único de leitura, e ela não é importada por rota
      // nenhuma: quem a chama é `lib/connectors/check.ts`.
      expect(/secret-bridge/.test(fonte), `${f} importa a ponte de segredo`).toBe(false);
      // Nenhum campo de valor sai pela resposta.
      for (const proibido of ["secret:", "vault_path", "credentialValue", "secretValue"]) {
        expect(fonte.includes(proibido), `${f} expõe ${proibido}`).toBe(false);
      }
    }
  });

  it("a rota de preflight do 1A.2 não resolve valor de segredo", () => {
    // A rota existe agora, e o que precisa continuar valendo é a garantia, não
    // a ausência: ela verifica EXISTÊNCIA e POLÍTICA, nunca lê (FR-035, SR-008).
    const preflight = routeFiles().filter((f) => /preflight/i.test(f));
    for (const f of preflight) {
      const src = readFileSync(f, "utf8");
      expect(/readSecret|getValue|secret\/data/i.test(src), `${f} lê valor`).toBe(false);
      expect(src).toContain("checkReference");
    }
  });

  it("o contrato 1A.1 não declara rotas entregues em incrementos posteriores", () => {
    const api = readFileSync(join(CONTRACTS, "product-api-v1.yaml"), "utf8");
    for (const rota of ["/api/preflight", "/api/connectors"]) {
      expect(api.includes(`\n  ${rota}:`), `${rota} não deve existir no 1A.1`).toBe(false);
    }
  });

  it("auditSubject não escapa para resposta nem para log (SR-010)", () => {
    // `auditSubject` existe só para dar ator à trilha numa tentativa falha.
    // Se vazar em corpo de resposta ou em campo de log, vira oráculo de
    // existência de usuário e desfaz a indistinguibilidade que o hash-isca
    // sustenta. A proibição vale para as rotas de hoje e para as de amanhã.
    const superficies = [
      ...routeFiles(),
      ...(existsSync(join(ROOT, "lib/observability"))
        ? readdirSync(join(ROOT, "lib/observability")).map((f) =>
            join(ROOT, "lib/observability", f),
          )
        : []),
    ];
    for (const f of superficies) {
      const src = readFileSync(f, "utf8");
      expect(/auditSubject/.test(src), `${f} menciona auditSubject`).toBe(false);
    }
  });

  it("toda ação da matriz que produz efeito declara campos de auditoria", () => {
    // Leitura não produz efeito e não entra na trilha — o 1A.1 fixou esse
    // padrão, e `alert.read` (1A.2) segue a mesma regra.
    const semEfeito = new Set(["environment.read", "unit.read", "user.read",
      "credential.read", "retention.read", "health.read", "audit.read",
      "alert.read", "maintenance.read", "connector.read",
      "destination.read", "destination.manage", "device.read",
      "device.validate", "device.raw_output.read", "sync.read",
      "copilot.conversation.read",
      "incident.read", "batfish.read",
      "automation.plan.read", "automation.plan.preview",
      // Incremento 5 / Corte B (T925) — leitura sem efeito, mesma regra.
      "automation.catalog.read", "automation.execution.read",
      "automation.window.read", "automation.vendor_limit.read",
      // Incremento 6 / AWX Real lab — leituras sem efeito (T1022/T1031/T1032).
      "automation.awx.health.read", "automation.catalog.align.read",
      "automation.inventory.binding.read"]);
    const auditadas = new Set(Object.keys(ALLOWED_FIELDS));
    for (const action of ACTIONS) {
      if (semEfeito.has(action)) continue;
      expect(auditadas.has(action), `${action} não declara campos em ALLOWED_FIELDS`).toBe(true);
    }
  });
});
