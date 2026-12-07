"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Evidencia = {
  kind: string;
  label: string;
  refId?: string;
  observedAt?: string;
  attachedAt: string;
};

type Incidente = {
  id: string;
  title: string;
  severity: string;
  state: string;
  deviceId: string | null;
  ticketRef: string | null;
  evidence?: unknown;
  updatedAt: string;
};

type Evento = {
  id: string;
  kind: string;
  summary: string;
  source: string;
  occurredAt: string;
  severity: string;
};

const KINDS = [
  { value: "oxidized_diff", label: "Diff Oxidized" },
  { value: "napalm_coleta", label: "Coleta NAPALM" },
  { value: "batfish_validation", label: "Validação Batfish" },
  { value: "ops_event", label: "Evento operacional" },
  { value: "outro", label: "Outro (metadado)" },
] as const;

function listaEvidencias(raw: unknown): Evidencia[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (x): x is Evidencia =>
      Boolean(x) &&
      typeof x === "object" &&
      typeof (x as Evidencia).kind === "string" &&
      typeof (x as Evidencia).label === "string",
  );
}

export default function IncidentesPage() {
  const [lista, setLista] = useState<Incidente[]>([]);
  const [titulo, setTitulo] = useState("");
  const [severidade, setSeveridade] = useState("media");
  const [ticketRef, setTicketRef] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [correlacao, setCorrelacao] = useState<Record<string, Evento[]>>({});
  const [evKind, setEvKind] = useState<string>("oxidized_diff");
  const [evLabel, setEvLabel] = useState("");
  const [evRef, setEvRef] = useState("");
  const [evTarget, setEvTarget] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregar() {
    const resposta = await fetch("/api/incidents");
    const json = (await resposta.json()) as { incidentes?: Incidente[]; erro?: string };
    if (!resposta.ok) {
      setErro(json.erro ?? "falha_ao_listar");
      return;
    }
    setLista(json.incidentes ?? []);
  }

  useEffect(() => {
    void carregar();
  }, []);

  async function criar() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch("/api/incidents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: titulo,
          severity: severidade,
          ticketRef: ticketRef.trim() || null,
          deviceId: deviceId.trim() || null,
        }),
      });
      const json = (await resposta.json()) as { erro?: string };
      if (!resposta.ok) {
        setErro(json.erro ?? "falha_ao_criar");
        return;
      }
      setTitulo("");
      setTicketRef("");
      setDeviceId("");
      await carregar();
    } catch {
      setErro("falha_ao_criar");
    } finally {
      setOcupado(false);
    }
  }

  async function correlacionar(id: string) {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/incidents/${id}/correlacao`);
      const json = (await resposta.json()) as { eventos?: Evento[]; erro?: string };
      if (!resposta.ok) {
        setErro(json.erro ?? "falha_correlacao");
        return;
      }
      setCorrelacao((atual) => ({ ...atual, [id]: json.eventos ?? [] }));
    } catch {
      setErro("falha_correlacao");
    } finally {
      setOcupado(false);
    }
  }

  async function anexar(id: string) {
    if (!evLabel.trim()) return;
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          evidence: {
            kind: evKind,
            label: evLabel.trim(),
            ...(evRef.trim() ? { refId: evRef.trim() } : {}),
          },
        }),
      });
      const json = (await resposta.json()) as { erro?: string };
      if (!resposta.ok) {
        setErro(json.erro ?? "falha_evidencia");
        return;
      }
      setEvLabel("");
      setEvRef("");
      setEvTarget(null);
      await carregar();
    } catch {
      setErro("falha_evidencia");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 text-[var(--netops-text)] md:p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Incidentes</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Centro operacional local. Correlação ±2h · evidências só como referência (sem dump).
          ITSM push desligado por padrão — ticket_ref é referência local.
        </p>
      </header>

      <section className="netops-card space-y-3" aria-label="Abrir incidente">
        <h2 className="text-sm font-medium">Abrir incidente</h2>
        <label className="block text-sm">
          Título
          <input
            className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Severidade
          <select
            className="mt-1 rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
            value={severidade}
            onChange={(e) => setSeveridade(e.target.value)}
          >
            <option value="baixa">baixa</option>
            <option value="media">media</option>
            <option value="alta">alta</option>
            <option value="critica">critica</option>
          </select>
        </label>
        <label className="block text-sm">
          Dispositivo (uuid, opcional)
          <input
            className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Referência de ticket (opcional)
          <input
            className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
            value={ticketRef}
            onChange={(e) => setTicketRef(e.target.value)}
            placeholder="ITSM-123"
          />
        </label>
        <button
          type="button"
          className="netops-btn-primary"
          disabled={ocupado || titulo.trim().length === 0}
          onClick={() => void criar()}
        >
          Abrir incidente
        </button>
      </section>

      {erro && (
        <p className="text-sm text-red-800 dark:text-red-300" role="alert">
          {erro}
        </p>
      )}

      <ul className="space-y-3 text-sm" aria-label="Lista de incidentes">
        {lista.length === 0 ? (
          <li className="netops-empty">Nenhum incidente neste ambiente.</li>
        ) : (
          lista.map((item) => {
            const evidencias = listaEvidencias(item.evidence);
            return (
              <li key={item.id} className="netops-card space-y-3">
                <p className="font-medium">
                  <Link href={`/incidentes/${item.id}`} className="netops-link">
                    {item.title}
                  </Link>
                </p>
                <p className="text-[var(--netops-muted)]">
                  {item.state} · {item.severity}
                  {item.ticketRef ? ` · ticket ${item.ticketRef}` : ""}
                  {item.deviceId ? ` · device ${item.deviceId.slice(0, 8)}` : ""}
                  {` · ${item.updatedAt}`}
                </p>
                {evidencias.length > 0 ? (
                  <ul className="space-y-1 text-xs" aria-label="Evidências anexadas">
                    {evidencias.map((ev, i) => (
                      <li key={`${ev.attachedAt}-${i}`} className="font-mono text-[var(--netops-muted)]">
                        [{ev.kind}] {ev.label}
                        {ev.refId ? ` · ref ${ev.refId.slice(0, 12)}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded border border-[var(--netops-border)] px-2 py-1 text-xs disabled:opacity-50"
                    disabled={ocupado || !item.deviceId}
                    onClick={() => void correlacionar(item.id)}
                  >
                    Correlacionar eventos
                  </button>
                  {item.state !== "encerrado" ? (
                    <button
                      type="button"
                      className="rounded border border-[var(--netops-border)] px-2 py-1 text-xs disabled:opacity-50"
                      disabled={ocupado}
                      onClick={() => setEvTarget(evTarget === item.id ? null : item.id)}
                    >
                      Anexar evidência
                    </button>
                  ) : null}
                </div>
                {evTarget === item.id ? (
                  <div className="space-y-2 border-t border-[var(--netops-border)] pt-3" data-testid="anexar-evidencia">
                    <label className="block text-xs">
                      Tipo
                      <select
                        className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
                        value={evKind}
                        onChange={(e) => setEvKind(e.target.value)}
                      >
                        {KINDS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {k.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs">
                      Rótulo (sem segredo / sem dump)
                      <input
                        className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
                        value={evLabel}
                        onChange={(e) => setEvLabel(e.target.value)}
                        placeholder="Diff 13:58 · rtr-filial-03"
                        maxLength={200}
                      />
                    </label>
                    <label className="block text-xs">
                      Ref. opcional (uuid truncável)
                      <input
                        className="mt-1 w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
                        value={evRef}
                        onChange={(e) => setEvRef(e.target.value)}
                        maxLength={64}
                      />
                    </label>
                    <button
                      type="button"
                      className="netops-btn-primary"
                      disabled={ocupado || !evLabel.trim()}
                      onClick={() => void anexar(item.id)}
                    >
                      Salvar referência
                    </button>
                  </div>
                ) : null}
                {correlacao[item.id] && (
                  <ul className="text-[var(--netops-muted)]">
                    {correlacao[item.id]!.length === 0 ? (
                      <li>Nenhum evento na janela de ±2h.</li>
                    ) : (
                      correlacao[item.id]!.map((ev) => (
                        <li key={ev.id}>
                          {ev.occurredAt} · [{ev.severity}] {ev.summary} · {ev.source}
                        </li>
                      ))
                    )}
                  </ul>
                )}
              </li>
            );
          })
        )}
      </ul>
    </main>
  );
}
