"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import type { ShellNavItem } from "./nav-config";
import type { ShellBadges } from "./sidebar";
import { MobileMenu } from "./mobile-menu";
import { CommandPalette } from "./command-palette";

export function ShellTopbar({
  items,
  escopoLabel,
  userLabel,
  roleLabel,
  badges,
  alertCount,
}: {
  items: readonly ShellNavItem[];
  escopoLabel: string;
  userLabel: string;
  roleLabel: string;
  badges?: ShellBadges;
  alertCount: number;
}) {
  const [paletaAberta, setPaletaAberta] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletaAberta(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const initials =
    userLabel
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "NA";

  return (
    <header
      className="flex h-14 shrink-0 items-center gap-3 border-b border-[var(--netops-border)] bg-[var(--netops-topbar-bg)] px-4"
      data-testid="shell-topbar"
    >
      <MobileMenu
        items={items}
        escopoLabel={escopoLabel}
        userLabel={userLabel}
        roleLabel={roleLabel}
        {...(badges ? { badges } : {})}
      />

      <div className="relative min-w-0 flex-1">
        <button
          type="button"
          className="flex w-full max-w-xl items-center justify-between rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-left text-sm text-[var(--netops-muted)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          data-testid="shell-search"
          onClick={() => setPaletaAberta(true)}
        >
          Buscar telas e dispositivos
          <kbd className="hidden rounded border border-[var(--netops-border)] px-1.5 py-0.5 text-[10px] sm:inline">
            ⌘K
          </kbd>
        </button>
        <CommandPalette
          telas={items.map((item) => ({ href: item.href, label: item.label }))}
          aberto={paletaAberta}
          onFechar={() => setPaletaAberta(false)}
        />
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/alertas"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--netops-border)] text-[var(--netops-muted)] hover:text-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          aria-label="Notificações"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 7H3s3 0 3-7Z"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
            <path d="M10 19a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
          {alertCount > 0 ? (
            <span className="absolute -right-1 -top-1 rounded-full bg-red-700 px-1 text-[10px] font-semibold text-white">
              {alertCount > 99 ? "99+" : alertCount}
            </span>
          ) : null}
        </Link>

        <ThemeToggle />

        <a
          href="https://github.com/jrpgricardo/netops-renove"
          target="_blank"
          rel="noreferrer"
          className="hidden h-9 w-9 items-center justify-center rounded-md border border-[var(--netops-border)] text-[var(--netops-muted)] hover:text-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] sm:inline-flex"
          aria-label="Ajuda"
        >
          <span className="text-sm font-semibold">?</span>
        </a>

        <div className="hidden items-center gap-2 sm:flex" data-testid="shell-avatar">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--netops-accent-strong)] text-xs font-semibold text-white">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[var(--netops-text)]">{userLabel}</p>
            <p className="truncate text-xs text-[var(--netops-muted)]">{roleLabel}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
