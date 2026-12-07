"use client";

/**
 * `ConversaLista` (ux-spec §9, F5) — metadados sanitizados das conversas do
 * usuário no escopo ativo. `GET /api/copilot/conversations` (T623) ainda não
 * existe nesta subfase (UX-only, T624–T627): uma resposta que não seja 2xx é
 * tratada como "sem histórico disponível", nunca como erro que bloqueia uma
 * conversa nova.
 */
import { useEffect, useState } from "react";
import type { ConversaMetaUi } from "./types";

type Props = {
  conversationId: string | null;
  onSelect: (id: string) => void;
};

export function ConversaLista({ conversationId, onSelect }: Props) {
  const [conversas, setConversas] = useState<ConversaMetaUi[] | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      try {
        const r = await fetch("/api/copilot/conversations");
        if (!r.ok) {
          if (ativo) setConversas([]);
          return;
        }
        const body = (await r.json()) as {
          conversations: Array<{
            id: string;
            title: string | null;
            created_at?: string;
            updated_at?: string;
            createdAt?: string;
            updatedAt?: string;
          }>;
        };
        if (ativo) {
          setConversas(
            body.conversations.map((c) => ({
              id: c.id,
              title: c.title,
              createdAt: c.createdAt ?? c.created_at ?? new Date().toISOString(),
              updatedAt: c.updatedAt ?? c.updated_at ?? new Date().toISOString(),
            })),
          );
        }
      } catch {
        if (ativo) setConversas([]);
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  if (conversas === null) {
    return <p className="font-mono text-xs text-[var(--netops-muted)]">[CARREGANDO HISTÓRICO…]</p>;
  }
  if (conversas.length === 0) {
    return <p className="font-mono text-xs text-[var(--netops-muted)]">[SEM CONVERSAS ANTERIORES]</p>;
  }

  return (
    <ul aria-label="Conversas anteriores no escopo ativo" className="space-y-1">
      {conversas.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onSelect(c.id)}
            aria-current={c.id === conversationId ? "true" : undefined}
            className={`w-full truncate rounded px-2 py-1 text-left text-sm focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] ${
              c.id === conversationId ? "bg-[var(--netops-card)] text-[var(--netops-text)]" : "text-[var(--netops-muted)] hover:bg-[var(--netops-card)]"
            }`}
          >
            {c.title ?? "Conversa sem título"}
          </button>
        </li>
      ))}
    </ul>
  );
}
