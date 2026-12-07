"use client";

import { useCallback, useEffect, useState } from "react";

type Workspace = {
  id: string;
  label: string;
  site: string | null;
  blockOnCritical: boolean;
};

type Snapshot = {
  id: string;
  label: string;
  deviceIds: string[];
  createdAt: string;
};

type Validacao = {
  id: string;
  caseKind: string;
  outcome: string;
  limitations: string;
  summary: string;
  createdAt: string;
};

const CASOS = [
  { value: "reachability", label: "Reachability" },
  { value: "rota", label: "Rota" },
  { value: "interface_critica", label: "Interface crítica" },
] as const;

export default function BatfishPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [ativo, setAtivo] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [validacoes, setValidacoes] = useState<Validacao[]>([]);
  const [rotuloWs, setRotuloWs] = useState("");
  const [site, setSite] = useState("");
  const [rotuloSnap, setRotuloSnap] = useState("");
  const [caso, setCaso] = useState<string>("reachability");
  const [snapId, setSnapId] = useState("");
  const [src, setSrc] = useState("lab-a");
  const [dst, setDst] = useState("lab-c");
  const [iface, setIface] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregarWs = useCallback(async () => {
    const res = await fetch("/api/batfish/workspaces");
    const json = (await res.json()) as { workspaces?: Workspace[]; erro?: string };
    if (!res.ok) {
      setErro(json.erro ?? "falha_ao_listar");
      return;
    }
    setWorkspaces(json.workspaces ?? []);
  }, []);

  const carregarDetalhe = useCallback(async (workspaceId: string) => {
    const [sRes, vRes] = await Promise.all([
      fetch(`/api/batfish/snapshots?workspaceId=${encodeURIComponent(workspaceId)}`),
      fetch(`/api/batfish/validations?workspaceId=${encodeURIComponent(workspaceId)}`),
    ]);
    const sJson = (await sRes.json()) as { snapshots?: Snapshot[]; erro?: string };
    const vJson = (await vRes.json()) as { validations?: Validacao[]; erro?: string };
    if (!sRes.ok) {
      setErro(sJson.erro ?? "falha_snapshots");
      return;
    }
    if (!vRes.ok) {
      setErro(vJson.erro ?? "falha_validacoes");
      return;
    }
    setSnapshots(sJson.snapshots ?? []);
    setValidacoes(vJson.validations ?? []);
  }, []);

  useEffect(() => {
    void carregarWs();
  }, [carregarWs]);

  useEffect(() => {
    if (ativo) void carregarDetalhe(ativo);
  }, [ativo, carregarDetalhe]);

  async function criarWs() {
    setOcupado(true);
    setErro(null);
    try {
      const res = await fetch("/api/batfish/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: rotuloWs,
          site: site.trim() || null,
          blockOnCritical: false,
        }),
      });
      const json = (await res.json()) as { workspace?: Workspace; erro?: string };
      if (!res.ok) {
        setErro(json.erro ?? "falha_workspace");
        return;
      }
      setRotuloWs("");
      setSite("");
      await carregarWs();
      if (json.workspace) setAtivo(json.workspace.id);
    } catch {
      setErro("falha_workspace");
    } finally {
      setOcupado(false);
    }
  }

  async function criarSnap() {
    if (!ativo) return;
    setOcupado(true);
    setErro(null);
    try {
      const res = await fetch("/api/batfish/snapshots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workspaceId: ativo,
          label: rotuloSnap,
          deviceIds: [],
          sourceNote: "metadados locais — sem config bruta",
        }),
      });
      const json = (await res.json()) as { snapshot?: Snapshot; erro?: string };
      if (!res.ok) {
        setErro(json.erro ?? "falha_snapshot");
        return;
      }
      setRotuloSnap("");
      if (json.snapshot) setSnapId(json.snapshot.id);
      await carregarDetalhe(ativo);
    } catch {
      setErro("falha_snapshot");
    } finally {
      setOcupado(false);
    }
  }

  async function validar() {
    if (!ativo || !snapId) return;
    setOcupado(true);
    setErro(null);
    try {
      const res = await fetch("/api/batfish/validations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workspaceId: ativo,
          snapshotId: snapId,
          caseKind: caso,
          caseParams: {
            ...(src.trim() ? { src: src.trim() } : {}),
            ...(dst.trim() ? { dst: dst.trim() } : {}),
            ...(iface.trim() ? { interface: iface.trim() } : {}),
          },
        }),
      });
      const json = (await res.json()) as { validation?: Validacao; erro?: string };
      if (!res.ok) {
        setErro(json.erro ?? "falha_validacao");
        return;
      }
      await carregarDetalhe(ativo);
    } catch {
      setErro("falha_validacao");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6 text-[var(--netops-text)]">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Batfish</h1>
        <p className="mt-1 text-sm text-[var(--netops-muted)]">
          Workspace e casos pré-mudança. Com{" "}
          <code className="text-[var(--netops-accent-soft)]">NETOPS_BATFISH_MOTOR=lab_fixture</code>{" "}
          o lab avalia grafo declarado (não é parsing Batfish de config). Sem
          motor: <code className="text-[var(--netops-accent-soft)]">motor_ausente</code>. Um
          resultado positivo não substitui revisão de engenharia.
        </p>
      </header>

      {erro ? (
        <p className="text-sm text-red-400" role="alert">
          {erro}
        </p>
      ) : null}

      <section className="netops-card space-y-2">
        <h2 className="text-sm font-medium">Novo workspace</h2>
        <input
          className="w-full border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
          placeholder="Rótulo (ex.: site crítico)"
          value={rotuloWs}
          onChange={(e) => setRotuloWs(e.target.value)}
        />
        <input
          className="w-full border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
          placeholder="Site (opcional)"
          value={site}
          onChange={(e) => setSite(e.target.value)}
        />
        <button
          type="button"
          disabled={ocupado || !rotuloWs.trim()}
          className="rounded bg-[var(--netops-accent-strong)] px-3 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-40"
          onClick={() => void criarWs()}
        >
          Criar workspace
        </button>
      </section>

      <section className="netops-card space-y-2">
        <h2 className="text-sm font-medium">Workspaces</h2>
        {workspaces.length === 0 ? (
          <p className="text-sm text-[var(--netops-muted)]">Nenhum workspace neste ambiente.</p>
        ) : (
          <ul className="space-y-1">
            {workspaces.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  className={`text-left text-sm underline-offset-2 hover:underline ${
                    ativo === w.id ? "text-[var(--netops-text)]" : "text-[var(--netops-muted)]"
                  }`}
                  onClick={() => setAtivo(w.id)}
                >
                  {w.label}
                  {w.site ? ` · ${w.site}` : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {ativo ? (
        <>
          <section className="netops-card space-y-2">
            <h2 className="text-sm font-medium">Snapshot (metadados)</h2>
            <input
              className="w-full border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
              placeholder="Rótulo do snapshot"
              value={rotuloSnap}
              onChange={(e) => setRotuloSnap(e.target.value)}
            />
            <button
              type="button"
              disabled={ocupado || !rotuloSnap.trim()}
              className="rounded bg-[var(--netops-accent-strong)] px-3 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-40"
              onClick={() => void criarSnap()}
            >
              Registrar snapshot
            </button>
            <ul className="space-y-1 text-sm text-[var(--netops-muted)]">
              {snapshots.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={`hover:underline ${snapId === s.id ? "text-[var(--netops-text)]" : ""}`}
                    onClick={() => setSnapId(s.id)}
                  >
                    {s.label} · {new Date(s.createdAt).toLocaleString()}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="netops-card space-y-2">
            <h2 className="text-sm font-medium">Solicitar caso</h2>
            <select
              className="border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
              value={caso}
              onChange={(e) => setCaso(e.target.value)}
            >
              {CASOS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            {caso === "reachability" || caso === "rota" ? (
              <div className="flex flex-wrap gap-2">
                <input
                  className="border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
                  placeholder="src (ex.: lab-a)"
                  value={src}
                  onChange={(e) => setSrc(e.target.value)}
                />
                <input
                  className="border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
                  placeholder="dst (ex.: lab-c)"
                  value={dst}
                  onChange={(e) => setDst(e.target.value)}
                />
              </div>
            ) : (
              <input
                className="w-full border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 text-sm"
                placeholder="interface (ex.: GigabitEthernet0/0)"
                value={iface}
                onChange={(e) => setIface(e.target.value)}
              />
            )}
            <button
              type="button"
              disabled={ocupado || !snapId}
              className="rounded bg-[var(--netops-accent-strong)] px-3 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-40"
              onClick={() => void validar()}
            >
              Validar
            </button>
            <ul className="mt-2 space-y-2 text-sm">
              {validacoes.map((v) => (
                <li key={v.id} className="rounded border border-[var(--netops-border)] p-2">
                  <div className="text-[var(--netops-text)]">
                    {v.caseKind} ·{" "}
                    <span className="font-mono text-[var(--netops-warn)]">{v.outcome}</span>
                  </div>
                  <p className="mt-1 text-[var(--netops-muted)]">{v.summary}</p>
                  <p className="mt-1 text-xs text-[var(--netops-muted)]">{v.limitations}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </main>
  );
}
