import type { ReactNode } from "react";
import type { ShellNavItem } from "./nav-config";
import { ShellSidebar, type ShellBadges } from "./sidebar";
import { ShellTopbar } from "./topbar";
import { MobileBottomNav } from "./mobile-nav";

export function AppShell({
  items,
  escopoLabel,
  userLabel,
  roleLabel,
  badges,
  alertCount,
  children,
}: {
  items: readonly ShellNavItem[];
  escopoLabel: string;
  userLabel: string;
  roleLabel: string;
  badges: ShellBadges;
  alertCount: number;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-[var(--netops-bg)] text-[var(--netops-text)]" data-testid="app-shell">
      <div className="hidden md:flex">
        <ShellSidebar
          items={items}
          escopoLabel={escopoLabel}
          userLabel={userLabel}
          roleLabel={roleLabel}
          badges={badges}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <ShellTopbar
          items={items}
          escopoLabel={escopoLabel}
          userLabel={userLabel}
          roleLabel={roleLabel}
          badges={badges}
          alertCount={alertCount}
        />
        <div className="flex-1 pb-[4.5rem] md:pb-0">{children}</div>
        <MobileBottomNav />
      </div>
    </div>
  );
}
