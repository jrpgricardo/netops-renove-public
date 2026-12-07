/**
 * T042 + Fase 3 — Usuários/perfis com criação e membership no ambiente ativo.
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";
import { UsuariosAdmin } from "./usuarios-admin";

type Member = {
  id: string;
  login: string;
  role: string;
  env_slug: string;
  environment_id: string;
  status: string;
};

export default async function UsuariosPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    const podeLer = decide(perfil, "user.read").allowed;
    if (!podeLer) return { permitido: false as const };

    const rows = await tx<Member[]>`
      select u.id, u.login, m.role, e.slug as env_slug, m.environment_id, u.status
        from user_membership m
        join app_user u on u.id = m.user_id
        join environment e on e.id = m.environment_id
       order by u.login`;

    return {
      permitido: true as const,
      rows,
      environmentId: scope.environmentId,
      podeCriar: decide(perfil, "user.create").allowed,
      podeMembership:
        decide(perfil, "membership.assign").allowed || decide(perfil, "membership.revoke").allowed,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para usuários.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 text-[var(--netops-text)] md:p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Usuários e perfis</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Perfil por par organização e ambiente (FR-008). Efetivo a cada requisição —
          mudanças valem na próxima chamada sem derrubar sessão (FR-049).
        </p>
      </header>
      <UsuariosAdmin
        rows={r.data.rows}
        environmentId={r.data.environmentId}
        podeCriar={r.data.podeCriar}
        podeMembership={r.data.podeMembership}
      />
    </main>
  );
}
