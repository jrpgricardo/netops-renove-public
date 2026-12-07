/**
 * Shell NetworkAI (Fase 1) — sidebar + topbar + RBAC.
 * Substitui o header wrap legado; mantém o mesmo veredito de permissões.
 */
import type { ReactNode } from "react";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { CopilotoLauncher } from "@/components/copilot/copilot-launcher";
import { AppShell } from "@/components/shell/app-shell";
import { SHELL_NAV, type ShellNavItem } from "@/components/shell/nav-config";
import type { ShellBadges } from "@/components/shell/sidebar";
import { PLANOS_EM_CURSO } from "@/lib/ops/painel.js";

export default async function OrgLayout({ children }: { children: ReactNode }) {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };

    const items: ShellNavItem[] = SHELL_NAV.filter((c) =>
      decide(perfil, c.action as never).allowed,
    ).map(({ href, label, action, badgeKey }) =>
      badgeKey ? { href, label, action, badgeKey } : { href, label, action },
    );

    const copiloto = decide(perfil, "copilot.query").allowed;

    const [org] = await tx<{ name: string }[]>`
      select name from organization where id = ${scope.orgId}`;
    const [env] = await tx<{ name: string }[]>`
      select name from environment where id = ${scope.environmentId}`;
    const [user] = await tx<{ login: string }[]>`
      select login from app_user where id = ${scope.principal.userId}`;

    let incidentes = 0;
    let mudancas = 0;
    let backups = 0;
    let alertas = 0;

    if (decide(perfil, "incident.read").allowed) {
      const [row] = await tx<{ n: string }[]>`
        select count(*)::text as n from ops_incident
         where org_id = ${scope.orgId}
           and environment_id = ${scope.environmentId}
           and state is distinct from 'encerrado'`;
      incidentes = Number(row?.n ?? 0);
    }
    if (decide(perfil, "automation.plan.read").allowed) {
      const [row] = await tx<{ n: string }[]>`
        select count(*)::text as n from automation_plan
         where org_id = ${scope.orgId}
           and environment_id = ${scope.environmentId}
           and status = any(${[...PLANOS_EM_CURSO]})`;
      mudancas = Number(row?.n ?? 0);
    }
    if (decide(perfil, "device.read").allowed) {
      const [row] = await tx<{ n: string }[]>`
        select count(*)::text as n from device d
         where d.org_id = ${scope.orgId}
           and d.environment_id = ${scope.environmentId}
           and d.archived_at is null
           and not exists (
             select 1 from device_oxidized_node o where o.device_id = d.id
           )`;
      backups = Number(row?.n ?? 0);
    }
    if (decide(perfil, "alert.read").allowed) {
      const [row] = await tx<{ n: string }[]>`
        select count(*)::text as n from alert
         where org_id = ${scope.orgId}
           and environment_id = ${scope.environmentId}
           and state in ('aberto','reconhecido')`;
      alertas = Number(row?.n ?? 0);
    }

    const badges: ShellBadges = {
      incidentes,
      mudancas,
      backups,
    };

    const roleLabels: Record<string, string> = {
      admin_plataforma: "Administrador da plataforma",
      admin_tenant: "Administrador",
      operador: "Operador",
      leitor: "Leitor",
      aprovador: "Aprovador",
    };

    return {
      items,
      copiloto,
      escopoLabel: `${org?.name ?? "—"} · ${env?.name ?? "—"}`,
      userLabel: user?.login ?? "Usuário",
      roleLabel: roleLabels[scope.principal.role] ?? scope.principal.role,
      badges,
      alertCount: alertas,
    };
  });

  if (!r.ok) {
    return <>{children}</>;
  }

  return (
    <AppShell
      items={r.data.items}
      escopoLabel={r.data.escopoLabel}
      userLabel={r.data.userLabel}
      roleLabel={r.data.roleLabel}
      badges={r.data.badges}
      alertCount={r.data.alertCount}
    >
      {children}
      {r.data.copiloto ? <CopilotoLauncher escopoLabel={r.data.escopoLabel} /> : null}
    </AppShell>
  );
}
