/**
 * Itens do shell NetworkAI (mockup 04) — cada um exige ação RBAC de leitura.
 * Rotas novas (topologia/backups/relatórios/playbooks) usam páginas stub
 * alimentadas por APIs reais ou empty state.
 */
export type ShellNavItem = {
  href: string;
  label: string;
  action: string;
  badgeKey?: "incidentes" | "mudancas" | "backups";
};

export const SHELL_NAV: readonly ShellNavItem[] = [
  { href: "/painel", label: "Hoje", action: "device.read" },
  { href: "/clientes", label: "Clientes", action: "device.read" },
  { href: "/dispositivos", label: "Inventário", action: "device.read" },
  { href: "/topologia", label: "Topologia", action: "device.read" },
  { href: "/incidentes", label: "Incidentes", action: "incident.read", badgeKey: "incidentes" },
  { href: "/mudancas", label: "Mudanças", action: "automation.plan.read", badgeKey: "mudancas" },
  { href: "/copiloto", label: "IA Assistente", action: "copilot.query" },
  { href: "/playbooks", label: "Playbooks", action: "automation.plan.read" },
  { href: "/batfish", label: "Batfish", action: "batfish.read" },
  { href: "/backups", label: "Backups", action: "device.read", badgeKey: "backups" },
  { href: "/relatorios", label: "Relatórios", action: "audit.read" },
  { href: "/conectores", label: "Integrações", action: "connector.read" },
  { href: "/administracao", label: "Administração", action: "user.read" },
] as const;

/** Atalhos secundários sob Administração (ainda RBAC). */
export const ADMIN_LINKS: readonly ShellNavItem[] = [
  { href: "/ambientes", label: "Ambientes", action: "environment.read" },
  { href: "/usuarios", label: "Usuários", action: "user.read" },
  { href: "/credenciais", label: "Credenciais", action: "credential.read" },
  { href: "/destinos", label: "Destinos", action: "destination.read" },
  { href: "/alertas", label: "Alertas", action: "alert.read" },
  { href: "/saude", label: "Saúde", action: "health.read" },
  { href: "/auditoria", label: "Auditoria", action: "audit.read" },
] as const;
