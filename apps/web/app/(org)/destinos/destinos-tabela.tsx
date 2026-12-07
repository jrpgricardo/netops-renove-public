"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
type DestinoLinha = {
  id: string;
  kind: "host" | "prefix" | "domain";
  value: string;
  priority: number;
};

const ERRO_REMOVER =
  "Não foi possível remover o destino. Tente novamente ou verifique permissões.";

type Props = {
  destinos: DestinoLinha[];
  podeGerir: boolean;
};

export function DestinosTabela({ destinos, podeGerir }: Props) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [alvo, setAlvo] = useState<DestinoLinha | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  const abrirRemover = (d: DestinoLinha) => {
    setErro(null);
    setAlvo(d);
    dialogRef.current?.showModal();
  };

  const fecharDialog = () => {
    setAlvo(null);
    dialogRef.current?.close();
  };

  const confirmarRemover = () => {
    const destino = alvo;
    if (!destino) return;
    fecharDialog();
    setPendente(true);
    setErro(null);

    void (async () => {
      try {
        const res = await fetch(
          `/api/authorized-destinations?id=${encodeURIComponent(destino.id)}`,
          {
            method: "DELETE",
            headers: {
              Accept: "application/json",
              "X-NetOps-Client": "browser",
            },
            credentials: "same-origin",
          },
        );

        if (res.status === 204) {
          router.refresh();
          return;
        }

        setErro(ERRO_REMOVER);
      } catch {
        setErro(ERRO_REMOVER);
      } finally {
        setPendente(false);
      }
    })();
  };

  return (
    <>
      {erro ? (
        <div role="alert" aria-live="assertive" className="text-sm text-red-400">
          {erro}
        </div>
      ) : null}

      <div
        className="netops-card overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Tabela de destinos autorizados, rolável na horizontal"
      >
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <thead>
            <tr className="bg-[var(--netops-card)] text-left">
              <th className="border border-[var(--netops-border)] px-3 py-2">Tipo</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Valor</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Prioridade</th>
              {podeGerir ? (
                <th className="border border-[var(--netops-border)] px-3 py-2">Ações</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {destinos.map((d) => (
              <tr key={d.id} data-testid={`destino-row-${d.id}`}>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{d.kind}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{d.value}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{d.priority}</td>
                {podeGerir ? (
                  <td className="border border-[var(--netops-border)] px-3 py-2">
                    <button
                      type="button"
                      disabled={pendente}
                      data-testid={`destino-remover-${d.id}`}
                      aria-label={`Remover destino ${d.value}`}
                      onClick={() => abrirRemover(d)}
                      className="rounded border border-red-900/80 bg-red-950/40 px-2 py-1 text-xs font-medium text-red-300 hover:bg-red-900/50 focus:outline-none focus:ring-2 focus:ring-red-400 disabled:opacity-60"
                    >
                      Remover
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog
        ref={dialogRef}
        className="max-w-md rounded-lg border border-[var(--netops-border)] bg-[var(--netops-card)] p-6 text-[var(--netops-text)] backdrop:bg-black/60"
        onClose={fecharDialog}
        data-testid="destino-remover-dialog"
      >
        {alvo ? (
          <>
            <h2 className="text-base font-medium">Remover destino autorizado?</h2>
            <p className="mt-2 text-sm text-[var(--netops-muted)]">
              O host ou endereço <span className="font-mono text-[var(--netops-text)]">{alvo.value}</span>{" "}
              deixa de constar na allowlist deste ambiente. Equipamentos que dependam deste destino
              podem falhar na validação até um novo cadastro. A remoção é registrada em auditoria.
            </p>
          </>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={confirmarRemover}
            disabled={pendente || !alvo}
            className="rounded bg-red-800 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-400 disabled:opacity-60"
          >
            {pendente ? "Removendo…" : "Confirmar remoção"}
          </button>
          <button
            type="button"
            onClick={fecharDialog}
            disabled={pendente}
            className="rounded border border-[var(--netops-border)] px-3 py-2 text-sm text-[var(--netops-text)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] disabled:opacity-60"
          >
            Cancelar
          </button>
        </div>
      </dialog>
    </>
  );
}
