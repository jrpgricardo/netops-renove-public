import type { ReactNode } from "react";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { THEME_BOOT_SCRIPT } from "@/lib/theme/theme.js";

/**
 * Layout raiz (Princípio VII) · NetworkAI (Fase 1).
 *
 * `lang="pt-BR"` + skip link. Tema boot script evita flash claro/escuro.
 */
export const metadata = {
  title: "NetworkAI",
  description:
    "A plataforma inteligente de operações de rede — Inteligência Artificial + NetOps + Segurança",
  applicationName: "NetworkAI",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--netops-bg)] text-[var(--netops-text)]">
        <ThemeProvider>
          <a
            href="#conteudo"
            className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-[var(--netops-card)] focus:px-3 focus:py-2"
          >
            Ir para o conteúdo
          </a>
          <div id="conteudo">{children}</div>
        </ThemeProvider>
      </body>
    </html>
  );
}
