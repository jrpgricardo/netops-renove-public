"use client";

/**
 * Botão fixo que abre o drawer do Copiloto (ux-spec §1, §9).
 *
 * Renderizado pelo layout `(org)` apenas quando `copilot.query` é permitido —
 * sem a permissão, este componente nem chega a montar (ux-spec §6 "Sem
 * copilot.query, o launcher permanece oculto"). Oculto também em `/copiloto`,
 * onde a mesma conversa já ocupa a rota inteira.
 */
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { CopilotoDrawer } from "./copilot-drawer";

type Props = { escopoLabel: string };

export function CopilotoLauncher({ escopoLabel }: Props) {
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);
  const botaoRef = useRef<HTMLButtonElement>(null);

  // Workspace completo em /copiloto; no Dashboard o painel lateral cobre o caso desktop.
  if (pathname?.startsWith("/copiloto") || pathname === "/painel") return null;

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        onClick={() => setAberto(true)}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        data-testid="copiloto-fab"
        className="fixed bottom-20 right-4 z-50 rounded-full bg-[var(--netops-accent-strong)] px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-[var(--netops-accent-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] md:bottom-4"
      >
        Copiloto
      </button>
      {aberto && (
        <CopilotoDrawer
          escopoLabel={escopoLabel}
          onClose={() => {
            setAberto(false);
            botaoRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
