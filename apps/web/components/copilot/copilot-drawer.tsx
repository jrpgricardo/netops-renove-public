"use client";

/**
 * Shell do painel lateral do Copiloto (ux-spec §1, §7).
 *
 * Trap de foco só existe enquanto o drawer está aberto — Tab não deve
 * escapar para o conteúdo da rota por trás dele, e Esc fecha devolvendo o
 * foco ao botão que abriu (responsabilidade do chamador via `onClose`).
 */
import { useEffect, useRef } from "react";
import { CopilotoChat } from "./copilot-chat";

type Props = {
  escopoLabel: string;
  onClose: () => void;
};

const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function CopilotoDrawer({ escopoLabel, onClose }: Props) {
  const painelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const painel = painelRef.current;
    // Foco inicial vai direto para a pergunta (F1: abrir e digitar), não para
    // o botão fechar — que seria o primeiro elemento focável em ordem de DOM.
    const alvo =
      painel?.querySelector<HTMLElement>("textarea") ?? painel?.querySelector<HTMLElement>(SELETOR_FOCAVEL);
    alvo?.focus();

    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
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
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [onClose]);

  return (
    <div
      ref={painelRef}
      role="complementary"
      aria-label="Copiloto NetOps"
      className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-[var(--netops-border)] bg-[var(--netops-bg)] shadow-xl sm:w-[400px]"
    >
      <header className="flex items-center justify-between border-b border-[var(--netops-border)] px-4 py-3">
        <div>
          <h2 className="text-sm font-medium text-[var(--netops-text)]">Copiloto</h2>
          <p className="font-mono text-xs text-[var(--netops-muted)]">{escopoLabel}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar Copiloto"
          className="rounded p-1 text-[var(--netops-muted)] hover:bg-[var(--netops-card)] hover:text-[var(--netops-text)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        >
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <div className="min-h-0 flex-1">
        <CopilotoChat />
      </div>
    </div>
  );
}
