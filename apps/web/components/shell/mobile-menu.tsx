"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { ShellNavItem } from "./nav-config";
import type { ShellBadges } from "./sidebar";
import { LogoutButton } from "./logout-button";
import { NavCount } from "./nav-count";

const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const MD_QUERY = "(min-width: 768px)";

/** Drawer mobile com nav completa + admin + sair (mockups 10/13). */
export function MobileMenu({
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
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const titleId = useId();
  const [org, env] = escopoLabel.split(" · ");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    // Devolve foco ao gatilho após fechar (padrão CopilotoLauncher).
    queueMicrotask(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Rotação / resize para desktop: fecha e libera scroll.
  useEffect(() => {
    const mq = window.matchMedia(MD_QUERY);
    const onChange = () => {
      if (mq.matches) setOpen(false);
    };
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const painel = panelRef.current;
    const alvo =
      painel?.querySelector<HTMLElement>('[data-testid="mobile-menu-close"]') ??
      painel?.querySelector<HTMLElement>(SELETOR_FOCAVEL);
    alvo?.focus();

    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !painel) return;
      const focaveis = Array.from(painel.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL));
      if (focaveis.length === 0) return;
      const inicio = focaveis[0]!;
      const fim = focaveis[focaveis.length - 1]!;
      if (e.shiftKey && document.activeElement === inicio) {
        e.preventDefault();
        fim.focus();
      } else if (!e.shiftKey && document.activeElement === fim) {
        e.preventDefault();
        inicio.focus();
      }
    };
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  const linkClass = (active: boolean) =>
    `flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] ${
      active
        ? "bg-[var(--netops-sidebar-active)] font-medium text-white"
        : "text-[var(--netops-sidebar-muted)] hover:bg-white/5 hover:text-[var(--netops-sidebar-text)]"
    }`;

  return (
    <div className="md:hidden">
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--netops-border)] text-[var(--netops-muted)] hover:text-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        aria-label={open ? "Fechar menu" : "Abrir menu"}
        aria-expanded={open}
        aria-controls="shell-mobile-drawer"
        data-testid="mobile-menu-toggle"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          )}
        </svg>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50" data-testid="mobile-menu-overlay">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Fechar menu"
            tabIndex={-1}
            onClick={close}
          />
          <aside
            ref={panelRef}
            id="shell-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] flex-col bg-[var(--netops-sidebar-bg)] text-[var(--netops-sidebar-text)] shadow-xl"
            data-testid="mobile-menu-drawer"
          >
            <div className="flex items-start justify-between border-b border-white/10 px-4 py-4">
              <div>
                <p id={titleId} className="text-sm font-semibold tracking-tight">
                  NetworkAI
                </p>
                <p className="text-[10px] text-[var(--netops-sidebar-muted)]">Menu</p>
              </div>
              <button
                type="button"
                data-testid="mobile-menu-close"
                aria-label="Fechar menu"
                className="rounded p-1 text-[var(--netops-sidebar-muted)] hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                onClick={close}
              >
                <span aria-hidden>×</span>
              </button>
            </div>

            {/* Nav + rodapé numa única área rolável — Sair alcançável em landscape curto. */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <nav aria-label="Navegação móvel completa" className="px-2 py-3">
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    const badge = item.badgeKey ? badges?.[item.badgeKey] : undefined;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={close}
                          className={linkClass(active)}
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

              <div className="mt-auto space-y-3 border-t border-white/10 p-3">
                <div className="rounded-md border border-white/10 bg-white/5 p-3">
                  <p className="text-[10px] uppercase tracking-wide text-[var(--netops-sidebar-muted)]">
                    Cliente atual
                  </p>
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
                    <Link
                      href="/administracao"
                      onClick={close}
                      className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                    >
                      Administração
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/alertas"
                      onClick={close}
                      className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                    >
                      Notificações
                    </Link>
                  </li>
                  <li>
                    <a
                      href="https://github.com/jrpgricardo/netops-renove"
                      target="_blank"
                      rel="noreferrer"
                      onClick={close}
                      className="block rounded px-2 py-1.5 hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                    >
                      Ajuda
                    </a>
                  </li>
                  <li>
                    <LogoutButton className="w-full rounded px-2 py-1.5 text-left hover:bg-white/5 hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60" />
                  </li>
                </ul>
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
