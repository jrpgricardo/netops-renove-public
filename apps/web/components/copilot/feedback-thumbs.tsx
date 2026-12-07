"use client";

import { useState } from "react";

/** T634 · thumbs + correção opcional; POST /api/copilot/feedback. */
export function FeedbackThumbs({
  conversationId,
  messageId,
}: {
  conversationId: string;
  messageId: string;
}) {
  const [estado, setEstado] = useState<"idle" | "enviando" | "ok" | "erro">("idle");
  const [nota, setNota] = useState("");
  const [mostrarNota, setMostrarNota] = useState(false);

  if (messageId.startsWith("tmp-")) return null;

  async function enviar(rating: "util" | "nao_util") {
    setEstado("enviando");
    try {
      const r = await fetch("/api/copilot/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversation_id: conversationId,
          message_id: messageId,
          rating,
          ...(nota.trim() ? { note: nota.trim() } : {}),
        }),
      });
      if (!r.ok) {
        setEstado("erro");
        return;
      }
      setEstado("ok");
      setMostrarNota(false);
    } catch {
      setEstado("erro");
    }
  }

  return (
    <div className="mt-2 space-y-2" data-testid="copilot-feedback">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--netops-muted)]">Esta resposta ajudou?</span>
        <button
          type="button"
          disabled={estado === "enviando" || estado === "ok"}
          onClick={() => void enviar("util")}
          className="rounded border border-[var(--netops-border)] px-2 py-0.5 text-[var(--netops-accent-soft)] disabled:opacity-50"
          aria-label="Marcar resposta como útil"
        >
          Útil
        </button>
        <button
          type="button"
          disabled={estado === "enviando" || estado === "ok"}
          onClick={() => {
            setMostrarNota(true);
            void enviar("nao_util");
          }}
          className="rounded border border-[var(--netops-border)] px-2 py-0.5 text-[var(--netops-muted)] disabled:opacity-50"
          aria-label="Marcar resposta como não útil"
        >
          Não útil
        </button>
        {estado === "ok" ? (
          <span role="status" className="text-[var(--netops-accent-soft)]">
            [FEEDBACK REGISTRADO]
          </span>
        ) : null}
        {estado === "erro" ? (
          <span role="alert" className="text-red-800 dark:text-red-300">
            [FALHA AO REGISTRAR]
          </span>
        ) : null}
      </div>
      {mostrarNota ? (
        <label className="block text-xs text-[var(--netops-muted)]">
          Correção opcional (sem segredo)
          <input
            className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm text-[var(--netops-text)]"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={1000}
            placeholder="O que estava incorreto ou faltando?"
          />
        </label>
      ) : null}
    </div>
  );
}
