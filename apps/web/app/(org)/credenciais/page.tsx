/**
 * T060 · Tela administrativa de credenciais (FR-024).
 *
 * O que a tela mostra é a definição operacional de FR-024: apelido, tipo,
 * responsável, versão, datas e estado. Não há campo de segredo omitido ou
 * mascarado com asteriscos — não existe valor a exibir, porque não existe
 * caminho de leitura que pudesse produzi-lo (SR-008). A ausência é o desenho,
 * e a tela diz isso ao operador em vez de deixá-lo procurando.
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";
import { METHODS, type AuthMethod } from "@/lib/vault/methods.js";
import { CredencialCreateForm } from "./credencial-form";

export const dynamic = "force-dynamic";

type Linha = {
  id: string;
  alias: string;
  auth_method: AuthMethod;
  owner_login: string;
  vault_version: number;
  status: "ativa" | "revogada";
  created_at: Date;
  rotated_at: Date | null;
  revoked_at: Date | null;
};

const data = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "—");

export default async function CredenciaisPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = {
      role: scope.principal.role,
      unitRestriction: scope.principal.unitRestriction,
    };
    const veredito = decide(perfil, "credential.read");
    if (!veredito.allowed) {
      return { negado: true as const, linhas: [] as Linha[], podeCriar: false };
    }

    const linhas = await tx<Linha[]>`
      select c.id, c.alias, c.auth_method, u.login as owner_login, c.vault_version,
             c.status, c.created_at, c.rotated_at, c.revoked_at
        from credential c join app_user u on u.id = c.owner_user_id
       order by c.status, c.alias`;
    return {
      negado: false as const,
      linhas,
      podeCriar: decide(perfil, "credential.create").allowed,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (r.data.negado) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA CREDENCIAIS]</p>
      </main>
    );
  }

  const { linhas, podeCriar } = r.data;
  const ativas = linhas.filter((l) => l.status === "ativa").length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Credenciais</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          O valor do segredo vive no cofre e não é legível pela plataforma. Para trocá-lo, use
          rotação — não existe leitura (SR-007, SR-008).
        </p>
        <p className="font-mono text-xs text-[var(--netops-muted)]">
          [{ativas} ATIVA{ativas === 1 ? "" : "S"}] de {linhas.length} no escopo ativo
        </p>
      </header>

      {podeCriar ? (
        <CredencialCreateForm />
      ) : (
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA CADASTRAR CREDENCIAL]</p>
      )}

      <div
        className="netops-card overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Tabela de credenciais, rolável na horizontal"
      >
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <thead>
            <tr className="bg-[var(--netops-card)] text-left">
              <th className="border border-[var(--netops-border)] px-3 py-2">Apelido</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Tipo de autenticação</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Responsável</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Versão</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Criada</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Última rotação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.id}>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{l.alias}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  {METHODS[l.auth_method].label}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                  {l.owner_login}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">v{l.vault_version}</td>
                {/* Rótulo textual; cor nunca é o único meio (Princípio VII). */}
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  [{l.status === "ativa" ? "ATIVA" : "REVOGADA"}] {l.status}
                  {l.status === "revogada" && (
                    <span className="ml-1 text-[var(--netops-muted)]">— segredo destruído em {data(l.revoked_at)}</span>
                  )}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                  {data(l.created_at)}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                  {data(l.rotated_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {linhas.length === 0 && (
        <p className="font-mono text-sm">
          [NENHUMA CREDENCIAL] neste par organização e ambiente.
        </p>
      )}

      <p className="text-xs text-[var(--netops-muted)]">
        A revogação destrói todas as versões do segredo no cofre e não pode ser desfeita. O registro
        da credencial permanece, com estado &quot;revogada&quot;, para a auditoria (FR-051).
      </p>
    </main>
  );
}
