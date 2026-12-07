import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ_WEB = join(import.meta.dirname, "../..");
const LAYOUT = join(RAIZ_WEB, "app/(org)/layout.tsx");
const NAV_CONFIG = join(RAIZ_WEB, "components/shell/nav-config.ts");
const SIDEBAR = join(RAIZ_WEB, "components/shell/sidebar.tsx");
const GLOBALS = join(RAIZ_WEB, "app/globals.css");

describe("shell NetworkAI — contrato de navegação org (Fase 1)", () => {
  it("nav mostra Hoje e Clientes com dados do escopo real", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/painel", label: "Hoje"');
    expect(fonte).toContain('href: "/clientes", label: "Clientes"');
    expect(fonte).not.toContain('label: "Dashboard"');
  });

  it("nav-config inclui Mudanças/Automação com automation.plan.read", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/mudancas"');
    expect(fonte).toContain('action: "automation.plan.read"');
    expect(fonte).toContain('href: "/playbooks"');
  });

  it("nav-config inclui Credenciais e Destinos sob ADMIN_LINKS", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/credenciais"');
    expect(fonte).toContain('action: "credential.read"');
    expect(fonte).toContain('href: "/destinos"');
    expect(fonte).toContain('action: "destination.read"');
  });

  it("nav-config inclui Incidentes com incident.read", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/incidentes"');
    expect(fonte).toContain('action: "incident.read"');
  });

  it("nav-config inclui Batfish com batfish.read", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/batfish"');
    expect(fonte).toContain('action: "batfish.read"');
  });

  it("B-039 · ADMIN_LINKS inclui Saúde, Alertas e Usuários", () => {
    const fonte = readFileSync(NAV_CONFIG, "utf8");
    expect(fonte).toContain('href: "/saude"');
    expect(fonte).toContain('action: "health.read"');
    expect(fonte).toContain('href: "/alertas"');
    expect(fonte).toContain('action: "alert.read"');
    expect(fonte).toContain('href: "/usuarios"');
    expect(fonte).toContain('action: "user.read"');
  });

  it("layout org usa AppShell + SHELL_NAV (não OrgNav legado)", () => {
    const fonte = readFileSync(LAYOUT, "utf8");
    expect(fonte).toContain("AppShell");
    expect(fonte).toContain("SHELL_NAV");
    expect(fonte).not.toContain("OrgNav");
  });

  it("sidebar expõe landmark, marca NetworkAI e foco visível", () => {
    const fonte = readFileSync(SIDEBAR, "utf8");
    expect(fonte).toContain('aria-label="Navegação principal"');
    expect(fonte).toContain("focus:ring");
    expect(fonte).toContain("NetworkAI");
    expect(fonte).toContain("escopoLabel");
  });

  it("B-041 · tokens da galeria estão em globals.css (claro + escuro)", () => {
    const fonte = readFileSync(GLOBALS, "utf8");
    expect(fonte).toContain("--netops-card");
    expect(fonte).toContain("--netops-accent");
    expect(fonte).toContain("html.dark");
    expect(fonte).toContain("--netops-sidebar-bg");
  });
});
