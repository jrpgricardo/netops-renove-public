import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../..");

describe("UI cadastro credencial/destino — contrato de segurança", () => {
  it("formulário de credencial usa password e não registra o segredo", () => {
    const fonte = readFileSync(join(RAIZ, "app/(org)/credenciais/credencial-form.tsx"), "utf8");
    expect(fonte).toContain('type="password"');
    expect(fonte).toContain('autoComplete="new-password"');
    expect(fonte).toContain('useState<AuthMethod>("https_basic")');
    expect(fonte).toContain("username");
    expect(fonte).toContain('name="password"');
    expect(fonte).not.toMatch(/console\.(log|debug|info|warn|error).*secret/i);
    expect(fonte).toContain("ERRO_GENERICO");
  });

  it("formulário de destino fixa kind=host e mensagem genérica de erro", () => {
    const fonte = readFileSync(join(RAIZ, "app/(org)/destinos/destino-form.tsx"), "utf8");
    expect(fonte).toContain('kind: "host"');
    expect(fonte).toContain("ERRO_GENERICO");
    expect(fonte).not.toMatch(/console\.(log|debug|info)/);
  });

  it("tabela de destinos remove via DELETE com diálogo de confirmação", () => {
    const fonte = readFileSync(join(RAIZ, "app/(org)/destinos/destinos-tabela.tsx"), "utf8");
    expect(fonte).toContain('method: "DELETE"');
    expect(fonte).toContain("/api/authorized-destinations?id=");
    expect(fonte).toContain("showModal");
    expect(fonte).toContain("router.refresh");
    expect(fonte).toContain("ERRO_REMOVER");
    expect(fonte).not.toMatch(/console\.(log|debug|info)/);
  });

  it("páginas condicionam formulário ao RBAC de escrita", () => {
    const cred = readFileSync(join(RAIZ, "app/(org)/credenciais/page.tsx"), "utf8");
    const dest = readFileSync(join(RAIZ, "app/(org)/destinos/page.tsx"), "utf8");
    expect(cred).toContain('"credential.create"');
    expect(cred).toContain("CredencialCreateForm");
    expect(dest).toContain('"destination.manage"');
    expect(dest).toContain("DestinoCreateForm");
    expect(dest).toContain("DestinosTabela");
    expect(dest).toContain("podeGerir");
  });
});
