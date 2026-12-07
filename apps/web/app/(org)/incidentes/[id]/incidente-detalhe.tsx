"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  IncidentStateBadge,
  SeverityBadge,
  relativeTime,
} from "@/components/dashboard/badges";

type Evidencia = {
  kind: string;
  label: string;
  refId?: string;
  observedAt?: string;
  attachedAt: string;
};

type Nota = { id: string; authorId: string; body: string; createdAt: string };

type Incidente = {
  id: string;
  title: string;
  severity: "baixa" | "media" | "alta" | "critica";
  state: "aberto" | "atribuido" | "encerrado";
  deviceId: string | null;
  assigneeUserId: string | null;
  causeProbable: string | null;
  actionTaken: string | null;
  ticketRef: string | null;
  evidence: unknown;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
};

type Raio = {
  dispositivo: { id: string; name: string; site: string } | null;
  mesmoSite: { id: string; name: string }[];
  vizinhos: string[];
  conflitos: number;
  outrosIncidentesAbertos: number;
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

export function IncidenteDetalhe({ id }: { id: string }) {
  const [incidente, setIncidente] = useState<Incidente | null>(null);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [raio, setRaio] = useState<Raio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState("");
  const [cause, setCause] = useState("");
  const [action, setAction] = useState("");
  const [evKind, setEvKind] = useState<string>("oxidized_diff");
  const [evLabel, setEvLabel] = useState("");
  const [evRef, setEvRef] = useState("");
  const [ticketRef, setTicketRef] = useState("");
  const [severity, setSeverity] = useState("media");

  const carregar = useCallback(async () => {
    setErro(null);
    const [det, corr] = await Promise.all([
      fetch(`/api/incidents/${id}`),
      fetch(`/api/incidents/${id}/correlacao`),
    ]);
    const detJson = (await det.json()) as {
      incidente?: Incidente;
      notas?: Nota[];
      raio?: Raio;
      erro?: string;
    };
    if (!det.ok) {
      setErro(detJson.erro ?? "falha_ao_carregar");
      setIncidente(null);
      setRaio(null);
      return;
    }
    setIncidente(detJson.incidente ?? null);
    setRaio(detJson.raio ?? null);
    setNotas(detJson.notas ?? []);
    if (detJson.incidente) {
      setTicketRef(detJson.incidente.ticketRef ?? "");
      setSeverity(detJson.incidente.severity);
    }
    if (corr.ok) {
      const c = (await corr.json()) as { eventos?: Evento[] };
      setEventos(c.eventos ?? []);
    }
  }, [id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function comentar() {
    if (!nota.trim()) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note: nota.trim() }),
      });
      const j = (await r.json()) as { erro?: string };
      if (!r.ok) {
        setErro(j.erro ?? "falha_ao_comentar");
        return;
      }
      setNota("");
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function salvarMetadados() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          severity,
          ticketRef: ticketRef.trim() || null,
        }),
      });
      const j = (await r.json()) as { erro?: string };
      if (!r.ok) {
        setErro(j.erro ?? "falha_ao_atualizar");
        return;
      }
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function anexarEvidencia() {
    if (!evLabel.trim()) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          evidence: {
            kind: evKind,
            label: evLabel.trim(),
            refId: evRef.trim() || undefined,
          },
        }),
      });
      const j = (await r.json()) as { erro?: string };
      if (!r.ok) {
        setErro(j.erro ?? "falha_evidencia");
        return;
      }
      setEvLabel("");
      setEvRef("");
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function encerrar() {
    if (!cause.trim() || !action.trim()) {
      setErro("encerramento_incompleto");
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/incidents/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          close: true,
          causeProbable: cause.trim(),
          actionTaken: action.trim(),
        }),
      });
      const j = (await r.json()) as { erro?: string };
      if (!r.ok) {
        setErro(j.erro ?? "falha_ao_encerrar");
        return;
      }
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  if (!incidente && !erro) {
    return <p className="p-6 text-sm text-[var(--netops-muted)]">Carregando incidente…</p>;
  }
  if (!incidente) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 p-6">
        <p className="text-sm text-[var(--netops-danger)]" role="alert">
          {erro ?? "Incidente não encontrado"}
        </p>
        <Link href="/incidentes" className="netops-link">
          Voltar à lista
        </Link>
      </main>
    );
  }

  const evidencias = listaEvidencias(incidente.evidence);
  const aberto = incidente.state !== "encerrado";

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 md:p-6" data-testid="page-incidente-detalhe">
      <header className="space-y-3">
        <p className="text-sm">
          <Link href="/incidentes" className="netops-link">
            ← Incidentes
          </Link>
        </p>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{incidente.title}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={incidente.severity} />
              <IncidentStateBadge state={incidente.state} />
              <span className="font-mono text-xs text-[var(--netops-muted)]">
                {incidente.id.slice(0, 8)} · atualizado {relativeTime(incidente.updatedAt)}
              </span>
            </div>
          </div>
          {incidente.deviceId ? (
            <Link href={`/dispositivos/${incidente.deviceId}`} className="netops-link text-sm">
              Abrir dispositivo
            </Link>
          ) : null}
        </div>
        {erro ? (
          <p className="text-sm text-[var(--netops-danger)]" role="alert">
            {erro}
          </p>
        ) : null}
      </header>

      <section className="netops-card space-y-2" data-testid="blast-radius" aria-labelledby="raio-titulo">
        <h2 id="raio-titulo" className="text-sm font-medium">Raio de impacto</h2>
        {!raio?.dispositivo ? (
          <p className="text-sm text-[var(--netops-muted)]">
            Este incidente não está ligado a um dispositivo. Sem isso não há vizinho, site nem mudança para cruzar.
          </p>
        ) : (
          <div className="space-y-2 text-sm">
            <p>
              {raio.dispositivo.name} · {raio.dispositivo.site}
            </p>
            <p className="text-[var(--netops-muted)]">
              {raio.mesmoSite.length} outro(s) no mesmo site · {raio.vizinhos.length} adjacência(s) NAPALM · {raio.conflitos} conflito(s) de plano · {raio.outrosIncidentesAbertos} outro(s) incidente(s) aberto(s) neste dispositivo
            </p>
            {raio.mesmoSite.length === 0 && raio.vizinhos.length === 0 && raio.conflitos === 0 ? (
              <p className="text-[var(--netops-muted)]">Nenhum impacto adicional registrado além do próprio dispositivo.</p>
            ) : null}
            {raio.vizinhos.length > 0 ? (
              <ul className="list-disc pl-5 text-[var(--netops-muted)]">
                {raio.vizinhos.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="netops-card space-y-3 lg:col-span-2" aria-labelledby="timeline-titulo">
          <h2 id="timeline-titulo" className="text-sm font-medium">
            Timeline
          </h2>
          <ul className="space-y-3 text-sm">
            <li className="border-b border-[var(--netops-border)] pb-2">
              <p className="font-mono text-[11px] text-[var(--netops-muted)]">
                {relativeTime(incidente.createdAt)} · criado
              </p>
              <p>Incidente aberto</p>
            </li>
            {notas.map((n) => (
              <li key={n.id} className="border-b border-[var(--netops-border)] pb-2">
                <p className="font-mono text-[11px] text-[var(--netops-muted)]">
                  {relativeTime(n.createdAt)} · nota
                </p>
                <p>{n.body}</p>
              </li>
            ))}
            {incidente.closedAt ? (
              <li className="border-b border-[var(--netops-border)] pb-2 last:border-0">
                <p className="font-mono text-[11px] text-[var(--netops-muted)]">
                  {relativeTime(incidente.closedAt)} · encerrado
                </p>
                <p>
                  {incidente.causeProbable} — {incidente.actionTaken}
                </p>
              </li>
            ) : null}
          </ul>
          {aberto ? (
            <div className="space-y-2 border-t border-[var(--netops-border)] pt-3">
              <label className="block text-xs text-[var(--netops-muted)]" htmlFor="nota-inc">
                Nova nota
              </label>
              <textarea
                id="nota-inc"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={ocupado || !nota.trim()}
                onClick={() => void comentar()}
                className="netops-btn-primary"
              >
                Adicionar nota
              </button>
            </div>
          ) : null}
        </section>

        <div className="space-y-4">
          <section className="netops-card space-y-3" aria-labelledby="meta-titulo">
            <h2 id="meta-titulo" className="text-sm font-medium">
              Metadados
            </h2>
            {aberto ? (
              <div className="space-y-2 text-sm">
                <label className="block text-xs text-[var(--netops-muted)]">
                  Severidade
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5"
                  >
                    <option value="baixa">Baixa</option>
                    <option value="media">Média</option>
                    <option value="alta">Alta</option>
                    <option value="critica">Crítica</option>
                  </select>
                </label>
                <label className="block text-xs text-[var(--netops-muted)]">
                  Ticket
                  <input
                    value={ticketRef}
                    onChange={(e) => setTicketRef(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5"
                  />
                </label>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void salvarMetadados()}
                  className="netops-btn-primary"
                >
                  Salvar
                </button>
              </div>
            ) : (
              <dl className="space-y-1 text-sm">
                <div>
                  <dt className="text-xs text-[var(--netops-muted)]">Ticket</dt>
                  <dd>{incidente.ticketRef || "—"}</dd>
                </div>
              </dl>
            )}
          </section>

          <section className="netops-card space-y-3" aria-labelledby="ev-titulo">
            <h2 id="ev-titulo" className="text-sm font-medium">
              Evidências
            </h2>
            {evidencias.length === 0 ? (
              <p className="netops-empty py-6">Nenhuma evidência anexada.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {evidencias.map((e, i) => (
                  <li key={`${e.kind}-${i}`} className="border-b border-[var(--netops-border)] pb-2">
                    <p className="font-medium">{e.label}</p>
                    <p className="font-mono text-[11px] text-[var(--netops-muted)]">
                      {e.kind}
                      {e.refId ? ` · ${e.refId}` : ""} · {relativeTime(e.attachedAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {aberto ? (
              <div className="space-y-2 border-t border-[var(--netops-border)] pt-3">
                <select
                  value={evKind}
                  onChange={(e) => setEvKind(e.target.value)}
                  className="w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
                >
                  {KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
                <input
                  value={evLabel}
                  onChange={(e) => setEvLabel(e.target.value)}
                  placeholder="Rótulo da evidência"
                  className="w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
                />
                <input
                  value={evRef}
                  onChange={(e) => setEvRef(e.target.value)}
                  placeholder="Ref (opcional)"
                  className="w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  disabled={ocupado || !evLabel.trim()}
                  onClick={() => void anexarEvidencia()}
                  className="netops-btn-primary"
                >
                  Anexar evidência
                </button>
              </div>
            ) : null}
          </section>
        </div>
      </div>

      <section className="netops-card space-y-3" aria-labelledby="corr-titulo">
        <h2 id="corr-titulo" className="text-sm font-medium">
          Eventos correlacionados
        </h2>
        {eventos.length === 0 ? (
          <div className="netops-empty py-6">
            Nenhum evento correlacionado (±2h no dispositivo do incidente).
          </div>
        ) : (
          <ul className="space-y-2 text-sm">
            {eventos.map((ev) => (
              <li key={ev.id} className="border-b border-[var(--netops-border)] pb-2 last:border-0">
                <p>{ev.summary}</p>
                <p className="font-mono text-[11px] text-[var(--netops-muted)]">
                  {relativeTime(ev.occurredAt)} · {ev.kind} · {ev.source}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {aberto ? (
        <section className="netops-card space-y-3" aria-labelledby="close-titulo">
          <h2 id="close-titulo" className="text-sm font-medium">
            Encerrar incidente
          </h2>
          <label className="block text-xs text-[var(--netops-muted)]">
            Causa provável
            <textarea
              value={cause}
              onChange={(e) => setCause(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs text-[var(--netops-muted)]">
            Ação tomada
            <textarea
              value={action}
              onChange={(e) => setAction(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] px-3 py-2 text-sm"
            />
          </label>
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void encerrar()}
            className="rounded-md border border-red-700 px-3 py-2 text-sm font-medium text-red-800 dark:text-red-300"
          >
            Encerrar
          </button>
        </section>
      ) : null}
    </main>
  );
}
