"use client";

import { useEffect, useState } from "react";

type Frescor = {
  ultimaColetaNapalm: string | null;
  vinculoOxidizedEm: string | null;
  validationState: string | null;
};

export function FrescorPainel({ deviceId }: { deviceId: string }) {
  const [frescor, setFrescor] = useState<Frescor | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      try {
        const resposta = await fetch(`/api/devices/${deviceId}/frescor`);
        const json = (await resposta.json()) as { frescor?: Frescor };
        if (ativo && resposta.ok && json.frescor) setFrescor(json.frescor);
      } catch {
        /* silencioso: frescor é auxiliar */
      }
    })();
    return () => {
      ativo = false;
    };
  }, [deviceId]);

  if (!frescor) return null;
  return (
    <p
      className="netops-card mt-3 text-sm text-[var(--netops-muted)]"
      aria-label="Frescor dos dados"
    >
      Frescor: NAPALM {frescor.ultimaColetaNapalm ?? "sem coleta"} · Oxidized vínculo{" "}
      {frescor.vinculoOxidizedEm ?? "ausente (não significa falta de backup)"} · validação{" "}
      {frescor.validationState ?? "—"}.
    </p>
  );
}
