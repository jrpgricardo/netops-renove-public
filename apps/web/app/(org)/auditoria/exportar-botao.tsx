"use client";

import { useState } from "react";

/**
 * Dispara POST /api/audit/export com os mesmos filtros da URL (FR-015).
 * A exportação é auditada na mesma transação no servidor.
 */
export function ExportarAuditoriaBotao({
  from,
  to,
  action,
  actorId,
}: {
  from?: string;
  to?: string;
  action?: string;
  actorId?: string;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function exportar() {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fetch("/api/audit/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          ...(action ? { action } : {}),
          ...(actorId ? { actor_id: actorId } : {}),
        }),
      });
      if (r.status === 403) {
        setAviso("[SEM PERMISSÃO PARA EXPORTAR]");
        return;
      }
      if (!r.ok) {
        setAviso("Falha na exportação.");
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `auditoria-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setAviso("Exportação concluída (registrada na trilha).");
    } catch {
      setAviso("Falha na exportação.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={ocupado}
        onClick={() => {
          void exportar();
        }}
        className="rounded bg-[var(--netops-accent-strong)] px-3 py-1.5 text-sm text-white disabled:opacity-50"
        data-testid="audit-export-button"
      >
        {ocupado ? "Exportando…" : "Exportar CSV"}
      </button>
      {aviso ? (
        <p className="text-sm text-[var(--netops-muted)]" role="status">
          {aviso}
        </p>
      ) : null}
    </div>
  );
}
