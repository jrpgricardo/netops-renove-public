"use client";

/**
 * Thread de conversa do Copiloto (ux-spec §2, §6, §7).
 *
 * O corpo principal (`answer`) é markdown pt-BR renderizado com sanitização;
 * os cartões de envelope (fatos/inferências/indisponível/recomendações) ficam
 * separados abaixo do markdown.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { parseCopilotQueryResponse } from "@/lib/copilot/envelope-ui.js";
import { CopilotMarkdown } from "./copilot-markdown";
import { EnvelopeCards } from "./envelope-cards";
import { FeedbackThumbs } from "./feedback-thumbs";
import type { MensagemUi } from "./types";

type Props = {
  conversationId?: string | null;
  mensagensIniciais?: MensagemUi[];
};

function idTemporario(): string {
  return `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function mensagemSistema(texto: string): MensagemUi {
  return {
    id: idTemporario(),
    role: "system",
    content: texto,
    envelope: null,
    createdAt: new Date().toISOString(),
  };
}

export function CopilotoChat({ conversationId: conversationIdInicial = null, mensagensIniciais = [] }: Props) {
  const [mensagens, setMensagens] = useState<MensagemUi[]>(mensagensIniciais);
  const [conversationId, setConversationId] = useState<string | null>(conversationIdInicial);
  const [pergunta, setPergunta] = useState("");
  const [carregando, setCarregando] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputId = useId();

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [mensagens, carregando]);

  const enviar = useCallback(async () => {
    const texto = pergunta.trim();
    if (!texto || carregando) return;

    setMensagens((prev) => [
      ...prev,
      { id: idTemporario(), role: "user", content: texto, envelope: null, createdAt: new Date().toISOString() },
    ]);
    setPergunta("");
    setCarregando(true);

    try {
      const r = await fetch("/api/copilot/query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question: texto,
          ...(conversationId ? { conversation_id: conversationId } : {}),
        }),
      });
      const corpoTexto = await r.text();

      if (r.status === 401) {
        setMensagens((prev) => [
          ...prev,
          mensagemSistema("[SESSÃO ENCERRADA] Entre novamente para continuar a conversa."),
        ]);
        return;
      }
      if (r.status === 403) {
        setMensagens((prev) => [...prev, mensagemSistema("[SEM PERMISSÃO PARA COPILOTO]")]);
        return;
      }
      if (r.status === 422) {
        setMensagens((prev) => [
          ...prev,
          mensagemSistema("[CONSULTA NEGADA] Pergunta inválida ou conversa arquivada."),
        ]);
        return;
      }
      if (r.status === 503) {
        let motivo = "";
        try {
          motivo = (JSON.parse(corpoTexto) as { error?: string }).error ?? "";
        } catch {
          motivo = "";
        }
        setMensagens((prev) => [
          ...prev,
          mensagemSistema(
            motivo === "gateway_indisponivel"
              ? "[COPILOTO INDISPONÍVEL] Gateway de IA fora do ar. Tente novamente em instantes."
              : "[CONSULTA NÃO REGISTRADA] A resposta não pôde ser auditada e não é exibida. Tente novamente ou contate o suporte.",
          ),
        ]);
        return;
      }
      if (!r.ok) {
        setMensagens((prev) => [
          ...prev,
          mensagemSistema("[CONSULTA NEGADA] Não foi possível processar a pergunta."),
        ]);
        return;
      }

      const body = parseCopilotQueryResponse(JSON.parse(corpoTexto));
      setConversationId(body.conversationId || conversationId);
      setMensagens((prev) => [
        ...prev,
        {
          id: body.messageId,
          role: "assistant",
          content: body.envelope.answer,
          envelope: body.envelope,
          createdAt: body.createdAt,
        },
      ]);
    } catch {
      setMensagens((prev) => [
        ...prev,
        mensagemSistema("[CONSULTA NÃO REGISTRADA] Falha de rede — tente novamente."),
      ]);
    } finally {
      setCarregando(false);
    }
  }, [pergunta, carregando, conversationId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Histórico de mensagens do Copiloto"
        className="flex-1 space-y-4 overflow-y-auto p-4"
      >
        {mensagens.length === 0 && !carregando && (
          <div className="space-y-1">
            <p className="font-mono text-sm">[COPILOTO PRONTO]</p>
            <p className="text-sm text-[var(--netops-muted)]">
              Pergunte sobre dispositivos, validações, alertas, conectores ou reconciliação neste
              ambiente.
            </p>
            <p className="text-sm text-[var(--netops-muted)]">Ex.: “Por que o roteador core está inválido?”</p>
          </div>
        )}

        {mensagens.map((m) => (
          <MensagemItem key={m.id} mensagem={m} conversationId={conversationId} />
        ))}

        {carregando && (
          <div role="status" aria-live="polite" className="space-y-2">
            <p className="font-mono text-sm">[CONSULTANDO…]</p>
            <div aria-hidden="true" className="space-y-1">
              <div className="h-3 w-3/4 rounded bg-[var(--netops-card)]" />
              <div className="h-3 w-2/3 rounded bg-[var(--netops-card)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--netops-card)]" />
            </div>
          </div>
        )}
      </div>

      <form
        className="border-t border-[var(--netops-border)] p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <label htmlFor={inputId} className="mb-1 block text-sm text-[var(--netops-muted)]">
          Pergunta ao Copiloto
        </label>
        <div className="flex gap-2">
          <textarea
            id={inputId}
            value={pergunta}
            onChange={(e) => setPergunta(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviar();
              }
            }}
            disabled={carregando}
            rows={2}
            maxLength={4000}
            placeholder="Pergunte sobre este ambiente…"
            className="flex-1 resize-none rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-sm text-[var(--netops-text)] focus:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          />
          <button
            type="submit"
            disabled={carregando || !pergunta.trim()}
            className="self-end rounded bg-[var(--netops-accent-strong)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50"
          >
            {carregando ? "Enviando…" : "Enviar"}
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--netops-muted)]">
          Evidências citadas são somente leitura — o Copiloto não executa mudança.
        </p>
      </form>
    </div>
  );
}

function MensagemItem({
  mensagem,
  conversationId,
}: {
  mensagem: MensagemUi;
  conversationId: string | null;
}) {
  if (mensagem.role === "system") {
    return <p className="font-mono text-sm text-[var(--netops-muted)]">{mensagem.content}</p>;
  }
  if (mensagem.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded bg-[var(--netops-card)] px-3 py-2 text-sm text-[var(--netops-text)]">
          {mensagem.content}
        </p>
      </div>
    );
  }
  return (
    <div className="max-w-[95%] space-y-2">
      <CopilotMarkdown content={mensagem.content} />
      {mensagem.envelope && <EnvelopeCards envelope={mensagem.envelope} />}
      {conversationId ? (
        <FeedbackThumbs conversationId={conversationId} messageId={mensagem.id} />
      ) : null}
    </div>
  );
}
