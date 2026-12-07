"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ShellNavItem } from "./nav-config";
import { LogoutButton } from "./logout-button";
import { NavCount } from "./nav-count";

export type ShellBadges = Partial<Record<"incidentes" | "mudancas" | "backups", number>>;

export function ShellSidebar({
  items,
  escopoLabel,
  userLabel,
  roleLabel,
  badges,
}: {
  items: readonly ShellNavItem[];
  escopoLabel: string;
  userLabel: string;
  roleLabel: string;
  badges?: ShellBadges;
}) {
  const pathname = usePathname();
  const [org, env] = escopoLabel.split(" · ");

  return (
    <aside
      className="flex w-60 shrink-0 flex-col border-r border-white/10 bg-[var(--netops-sidebar-bg)] text-[var(--netops-sidebar-text)]"
      data-testid="shell-sidebar"
    >
      <div className="border-b border-white/10 px-4 py-4">
        <Link href="/painel" className="flex items-center gap-2 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]">
          <img src="/brand/favicon-32.png" alt="" width={36} height={36} className="h-9 w-9 rounded" />
          <div>
            <p className="text-sm font-semibold tracking-tight">NetworkAI</p>
            <p className="text-[10px] text-[var(--netops-sidebar-muted)]">Renove Tecnologia</p>
          </div>
        </Link>
      </div>

      <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-0.5">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badge = item.badgeKey ? badges?.[item.badgeKey] : undefined;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] ${
                    active
                      ? "bg-[var(--netops-sidebar-active)] font-medium text-white"
                      : "text-[var(--netops-sidebar-muted)] hover:bg-white/5 hover:text-[var(--netops-sidebar-text)]"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <span>{item.label}</span>
                  {typeof badge === "number" && badge > 0 && item.badgeKey ? (
                    <NavCount kind={item.badgeKey} value={badge} />
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-3 border-t border-white/10 p-3">
        <div className="rounded-md border border-white/10 bg-white/5 p-3" data-testid="cliente-atual">
          <p className="text-[10px] uppercase tracking-wide text-[var(--netops-sidebar-muted)]">Cliente atual</p>
          <p className="mt-1 truncate text-sm font-medium">{org || escopoLabel || "—"}</p>
          {env ? (
            <span className="mt-1 inline-block rounded bg-emerald-800 px-1.5 py-0.5 text-[10px] font-medium text-white">
              {env}
            </span>
          ) : null}
        </div>
        <div className="px-1">
          <p className="truncate text-sm font-medium">{userLabel}</p>
          <p className="truncate text-xs text-[var(--netops-sidebar-muted)]">{roleLabel}</p>
        </div>
        <ul className="space-y-0.5 text-sm text-[var(--netops-sidebar-muted)]">
          <li>
            <Link href="/alertas" className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white">
              Notificações
            </Link>
          </li>
          <li>
            <Link href="/administracao" className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white">
              Configurações
            </Link>
          </li>
          <li>
            <a
              href="https://github.com/jrpgricardo/netops-renove"
              className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white"
              target="_blank"
              rel="noreferrer"
            >
              Ajuda
            </a>
          </li>
          <li>
            <LogoutButton className="w-full rounded px-2 py-1.5 text-left hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60" />
          </li>
        </ul>
      </div>
    </aside>
  );
}
