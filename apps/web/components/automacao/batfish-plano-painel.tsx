"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Validacao = {
  id: string;
  caseKind: string;
  outcome: string;
  limitations: string;
  summary: string;
  createdAt: string;
};

type Workspace = { id: string; label: string; blockOnCritical: boolean };
type Snapshot = { id: string; label: string };

const ROTULO_OUTCOME: Record<string, string> = {
  sucesso: "[SUCESSO]",
  falha: "[FALHA]",
  limitacao: "[LIMITAÇÃO]",
  motor_ausente: "[MOTOR AUSENTE]",
};

/**
 * B-046 · Superfície Batfish read-only no detalhe do plano + disparo associado.
 * Não altera máquina de estados do plano; copy de limitações sempre visível.
 */
export function BatfishPlanoPainel({
  planId,
  podeValidar,
}: {
  planId: string;
  podeValidar: boolean;
}) {
  const [validacoes, setValidacoes] = useState<Validacao[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [gate, setGate] = useState<string>("inativo");
  const [nota, setNota] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [snapshotId, setSnapshotId] = useState("");
  const [caso, setCaso] = useState("reachability");
  const [src, setSrc] = useState("lab-a");
  const [dst, setDst] = useState("lab-c");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [semPermissao, setSemPermissao] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    const r = await fetch(`/api/automacao/planos/${planId}/batfish`, { cache: "no-store" });
    if (r.status === 403) {
      setSemPermissao(true);
      return;
    }
    if (!r.ok) {
      setErro("Não foi possível carregar validações Batfish do plano.");
      return;
    }
    const data = (await r.json()) as {
      validations?: Validacao[];
      gate?: string;
      limitations_note?: string;
      workspaces?: Workspace[];
    };
    setValidacoes(data.validations ?? []);
    setGate(data.gate ?? "inativo");
    setNota(data.limitations_note ?? "");
    setWorkspaces(data.workspaces ?? []);
    setWorkspaceId((atual) => atual || data.workspaces?.[0]?.id || "");
  }, [planId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    if (!workspaceId) {
      setSnapshots([]);
      return;
    }
    void (async () => {
      const r = await fetch(
        `/api/batfish/snapshots?workspaceId=${encodeURIComponent(workspaceId)}`,
        { cache: "no-store" },
      );
      if (!r.ok) return;
      const data = (await r.json()) as { snapshots?: Snapshot[] };
      setSnapshots(data.snapshots ?? []);
      setSnapshotId((prev) => prev || data.snapshots?.[0]?.id || "");
    })();
  }, [workspaceId]);

  async function disparar() {
    if (!podeValidar || !workspaceId || !snapshotId) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await fetch(`/api/automacao/planos/${planId}/batfish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          snapshotId,
          caseKind: caso,
          caseParams: caso === "interface_critica" ? { interface: src } : { src, dst },
        }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Falha ao validar Batfish.");
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao validar Batfish.");
    } finally {
      setOcupado(false);
    }
  }

  if (semPermissao) {
    return (
      <section id="batfish" className="netops-card space-y-2" data-testid="painel-batfish-plano">
        <h2 className="text-base font-medium">Batfish</h2>
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA BATFISH]</p>
      </section>
    );
  }

  const ultima = validacoes[0];

  return (
    <section id="batfish" className="netops-card space-y-4" data-testid="painel-batfish-plano">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">Batfish (pré-mudança)</h2>
        <p className="font-mono text-xs text-[var(--netops-muted)]">
          gate: {gate}
        </p>
      </div>
      <p className="text-sm text-[var(--netops-muted)]">
        {nota ||
          "Resultado com limitações do motor lab; não substitui validação em produção."}
      </p>

      {ultima ? (
        <div className="space-y-1 rounded border border-[var(--netops-border)] p-3 text-sm">
          <p className="font-mono text-xs">
            {ROTULO_OUTCOME[ultima.outcome] ?? `[${ultima.outcome}]`} · {ultima.caseKind}
          </p>
          <p>{ultima.summary}</p>
          <p className="text-xs text-[var(--netops-muted)]">{ultima.limitations}</p>
        </div>
      ) : (
        <p className="text-sm text-[var(--netops-muted)]">
          Nenhuma validação Batfish associada a este plano ainda.
        </p>
      )}

      {validacoes.length > 1 ? (
        <ul className="space-y-1 text-xs text-[var(--netops-muted)]">
          {validacoes.slice(1, 5).map((v) => (
            <li key={v.id} className="font-mono">
              {ROTULO_OUTCOME[v.outcome] ?? v.outcome} · {v.caseKind} ·{" "}
              {v.createdAt.replace("T", " ").slice(0, 19)} UTC
            </li>
          ))}
        </ul>
      ) : null}

      {podeValidar ? (
        <div className="space-y-2 border-t border-[var(--netops-border)] pt-3">
          <h3 className="text-sm font-medium">Executar caso no escopo do plano</h3>
          <label className="block text-xs" htmlFor="bf-ws">
            Workspace
          </label>
          <select
            id="bf-ws"
            value={workspaceId}
            onChange={(e) => {
              setWorkspaceId(e.target.value);
              setSnapshotId("");
            }}
            className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
          >
            <option value="">Selecione…</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
          <label className="block text-xs" htmlFor="bf-snap">
            Snapshot
          </label>
          <select
            id="bf-snap"
            value={snapshotId}
            onChange={(e) => setSnapshotId(e.target.value)}
            className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
          >
            <option value="">Selecione…</option>
            {snapshots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <label className="block text-xs" htmlFor="bf-caso">
            Caso
          </label>
          <select
            id="bf-caso"
            value={caso}
            onChange={(e) => setCaso(e.target.value)}
            className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
          >
            <option value="reachability">Reachability</option>
            <option value="rota">Rota</option>
            <option value="interface_critica">Interface crítica</option>
          </select>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="origem ou interface"
              value={src}
              onChange={(e) => setSrc(e.target.value)}
              className="min-w-[8rem] flex-1 rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
              placeholder={caso === "interface_critica" ? "interface" : "src"}
            />
            {caso !== "interface_critica" ? (
              <input
                aria-label="destino"
                value={dst}
                onChange={(e) => setDst(e.target.value)}
                className="min-w-[8rem] flex-1 rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-sm"
                placeholder="dst"
              />
            ) : null}
          </div>
          <button
            type="button"
            disabled={ocupado || !workspaceId || !snapshotId}
            onClick={() => {
              void disparar();
            }}
            className="rounded bg-[var(--netops-accent-strong)] px-3 py-2 text-sm font-medium text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-50"
          >
            {ocupado ? "Validando…" : "Validar e associar ao plano"}
          </button>
        </div>
      ) : null}

      {erro ? (
        <p role="alert" className="text-sm text-red-800 dark:text-red-300">
          {erro}
        </p>
      ) : null}

      <p className="text-sm">
        <Link href="/batfish" className="netops-link">
          Abrir workspace Batfish
        </Link>
      </p>
    </section>
  );
}
