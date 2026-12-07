"use client";

/**
 * T1062 · AwxSaudeBadge — indicador de saúde/alinhamento do motor AWX lab.
 *
 * Consumidor da rota `GET /api/automacao/awx/saude`. Exibição somente-leitura:
 * nunca expõe URL, token ou qualquer segredo do motor (SR-114).
 *
 * B-048 (galeria): liga percepção de saúde AWX ↔ `/saude` e marca dado velho.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type AwxStatus = "saudavel" | "indisponivel" | "declarada" | "desalinhada";

type AwxHealth = {
  status: AwxStatus;
  version_pin: string | null;
  label: string | null;
  last_health_at: string | null;
};

const STATUS_LABEL: Record<AwxStatus, string> = {
  saudavel: "Saudável",
  indisponivel: "Indisponível",
  declarada: "Aguardando sonda",
  desalinhada: "Desalinhada",
};

const STATUS_DOT: Record<AwxStatus, string> = {
  saudavel: "bg-[var(--netops-accent)]",
  indisponivel: "bg-[var(--netops-warn)]",
  declarada: "bg-[var(--netops-muted)]",
  desalinhada: "bg-orange-400",
};

const STATUS_TEXT: Record<AwxStatus, string> = {
  saudavel: "text-[var(--netops-accent-soft)]",
  indisponivel: "text-[var(--netops-warn)]",
  declarada: "text-[var(--netops-muted)]",
  desalinhada: "text-orange-800 dark:text-orange-300",
};

const POLL_MS = 30_000;
/** Sem sondagem recente → tratar como desconhecido (não como saudável). */
const STALE_MS = 90_000;

function isStale(lastHealthAt: string | null | undefined): boolean {
  if (!lastHealthAt) return true;
  const t = Date.parse(lastHealthAt);
  if (Number.isNaN(t)) return true;
  return Date.now() - t > STALE_MS;
}

export function AwxSaudeBadge() {
  const [health, setHealth] = useState<AwxHealth | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const buscar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/automacao/awx/saude", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        setErro(`Motor AWX inacessível (${res.status})`);
        return;
      }
      const data = (await res.json()) as AwxHealth;
      setHealth(data);
    } catch {
      setErro("Falha ao consultar saúde AWX.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void buscar();
    intervalRef.current = setInterval(() => void buscar(), POLL_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [buscar]);

  const status: AwxStatus = health?.status ?? "declarada";
  const velho = isStale(health?.last_health_at);

  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--netops-border)] bg-[var(--netops-card)] px-4 py-2 text-sm"
      aria-label="Indicador de saúde do motor AWX laboratório"
      data-testid="awx-saude-badge"
    >
      <span
        className={`h-2 w-2 flex-shrink-0 rounded-full ${STATUS_DOT[status]}`}
        aria-hidden="true"
      />
      <span className={`font-mono font-semibold ${STATUS_TEXT[status]}`}>
        AWX Lab — {STATUS_LABEL[status]}
      </span>

      {velho ? (
        <span
          className="font-mono text-xs text-[var(--netops-warn)]"
          data-testid="awx-saude-stale"
        >
          [DADO VELHO]
        </span>
      ) : null}

      {health?.version_pin ? (
        <span className="ml-1 text-[var(--netops-muted)]">{health.version_pin}</span>
      ) : null}

      {health?.last_health_at ? (
        <span className="text-[var(--netops-muted)]" title="Última verificação">
          {new Date(health.last_health_at).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })}
        </span>
      ) : (
        <span className="text-[var(--netops-muted)]">nunca verificado</span>
      )}

      <Link
        href="/saude"
        className="netops-link text-xs"
        data-testid="awx-saude-link"
      >
        Ver saúde da plataforma
      </Link>

      <button
        onClick={() => void buscar()}
        disabled={carregando}
        className="rounded px-2 py-0.5 text-xs text-[var(--netops-muted)] hover:bg-[var(--netops-border)] disabled:opacity-40"
        aria-label="Atualizar saúde AWX"
        title="Atualizar"
        type="button"
      >
        {carregando ? "…" : "↺"}
      </button>

      {erro ? (
        <span className="text-xs text-red-400" role="alert">
          {erro}
        </span>
      ) : null}
    </div>
  );
}
