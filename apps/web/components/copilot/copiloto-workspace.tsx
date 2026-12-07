"use client";

/**
 * Orquestra histórico (F5) + thread ativa na rota `/copiloto` (B-047 densidade NOC).
 * O drawer NÃO usa este componente — consulta rápida no turno não navega histórico.
 */
import { useCallback, useState } from "react";
import { CopilotoChat } from "./copilot-chat";
import { ConversaLista } from "./conversa-lista";
import { toEnvelopeUi } from "@/lib/copilot/envelope-ui.js";
import type { CopilotEnvelope } from "@/lib/copilot/envelope.js";
import type { EnvelopeUi, MensagemUi, PapelMensagem } from "./types";

type MensagemApi = {
  id: string;
  role: PapelMensagem;
  content_markdown: string;
  envelope?: CopilotEnvelope | null;
  envelope_json?: CopilotEnvelope | null;
  created_at: string;
};

function envelopeParaUi(raw: CopilotEnvelope | null | undefined): EnvelopeUi | null {
  if (!raw) return null;
  return toEnvelopeUi(raw);
}

export function CopilotoWorkspace() {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<MensagemUi[]>([]);
  const [carregandoConversa, setCarregandoConversa] = useState(false);

  const selecionar = useCallback(async (id: string) => {
    setCarregandoConversa(true);
    try {
      const r = await fetch(`/api/copilot/conversations/${id}`);
      if (!r.ok) return;
      const body = (await r.json()) as { messages: MensagemApi[] };
      setMensagens(
        body.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content_markdown,
          envelope: envelopeParaUi(m.envelope ?? m.envelope_json),
          createdAt:
            typeof m.created_at === "string" ? m.created_at : new Date(m.created_at).toISOString(),
        })),
      );
      setConversationId(id);
    } finally {
      setCarregandoConversa(false);
    }
  }, []);

  const nova = useCallback(() => {
    setConversationId(null);
    setMensagens([]);
  }, []);

  return (
    <div className="flex h-full min-h-0 gap-4">
      <aside className="hidden w-60 shrink-0 space-y-3 border-r border-[var(--netops-border)] pr-3 sm:block">
        <button
          type="button"
          onClick={nova}
          className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-left text-sm text-[var(--netops-accent-soft)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        >
          Nova conversa
        </button>
        <ConversaLista conversationId={conversationId} onSelect={(id) => void selecionar(id)} />
      </aside>
      <div className="min-h-0 flex-1">
        {carregandoConversa ? (
          <p role="status" aria-live="polite" className="p-4 font-mono text-sm">
            [CARREGANDO CONVERSA…]
          </p>
        ) : (
          <CopilotoChat
            key={conversationId ?? "nova"}
            conversationId={conversationId}
            mensagensIniciais={mensagens}
          />
        )}
      </div>
    </div>
  );
}
