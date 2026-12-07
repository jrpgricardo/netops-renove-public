"use client";

import Link from "next/link";
import { DiagnosticoPainel } from "../diagnostico-painel.js";
import { FrescorPainel } from "../frescor-painel.js";
import { LinhaTempoPainel } from "../linha-tempo-painel.js";
import { NapalmFactsPainel } from "../napalm-facts-painel.js";
import { OxidizedNodePainel } from "../oxidized-node-painel.js";
import { acaoSugerida, rotuloEstado } from "@/lib/devices/states.js";
import { ROTULO_ESTADO_INVENTARIO, ROTULO_ORIGEM } from "../types.js";

export type DispositivoPerfilProps = {
  dispositivo: {
    id: string;
    name: string;
    managementAddress: string;
    managementPort: number;
    vendorId: string;
    platformId: string;
    site: string;
    tags: string[];
    validationState: string;
    credentialId: string | null;
    lastValidatedAt: string | null;
    origin: string;
    inventoryState: string;
    serialNumber: string | null;
    nautobotExternalId: string | null;
    pendingHostFingerprint: string | null;
    pendingHostFingerprintKind: string | null;
  };
  conectoresOxidized: { id: string; kind: string; baseUrl: string }[];
  permissoes: {
    podeAtualizar: boolean;
    podeValidar: boolean;
    podeLerSaidaBruta: boolean;
    podeCriarPlano: boolean;
  };
};

/**
 * B-044 · Cabeçalho + abas operacionais do perfil (somente leitura estruturada).
 * Ações mutadoras de cadastro permanecem na lista `/dispositivos`.
 */
export function DispositivoPerfil({
  dispositivo: d,
  conectoresOxidized,
  permissoes,
}: DispositivoPerfilProps) {
  return (
    <div className="space-y-6">
      <header className="netops-card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{d.name}</h1>
            <p className="font-mono text-sm text-[var(--netops-muted)]">
              {d.managementAddress}:{d.managementPort}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <p className="rounded border border-[var(--netops-border)] px-2 py-1 font-mono text-xs">
              {rotuloEstado(d.validationState)}
            </p>
            {d.pendingHostFingerprint ? (
              <p className="rounded border border-amber-800 px-2 py-1 font-mono text-xs text-amber-800 dark:text-amber-200">
                [IDENTIDADE PENDENTE]
              </p>
            ) : d.validationState === "validated" ? (
              <p className="rounded border border-[var(--netops-border)] px-2 py-1 font-mono text-xs text-[var(--netops-accent-soft)]">
                [IDENTIDADE CONFIRMADA]
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-sm text-[var(--netops-muted)]">{acaoSugerida(d.validationState)}</p>
        <p className="font-mono text-xs text-[var(--netops-muted)]">
          {d.vendorId}/{d.platformId}
          {d.site ? ` · ${d.site}` : ""}
          {d.tags.length ? ` · tags: ${d.tags.join(", ")}` : ""}
          {d.credentialId ? " · credencial vinculada" : " · sem credencial"}
          {d.lastValidatedAt
            ? ` · última validação ${d.lastValidatedAt.replace("T", " ").slice(0, 19)} UTC`
            : " · nunca validado"}
        </p>
        <p className="font-mono text-xs text-[var(--netops-muted)]">
          origem: {ROTULO_ORIGEM[d.origin as keyof typeof ROTULO_ORIGEM] ?? d.origin}
          {" · "}
          inventário:{" "}
          {ROTULO_ESTADO_INVENTARIO[d.inventoryState as keyof typeof ROTULO_ESTADO_INVENTARIO] ??
            d.inventoryState}
          {d.serialNumber ? ` · série: ${d.serialNumber}` : " · série: —"}
          {d.nautobotExternalId
            ? ` · Nautobot ID: ${d.nautobotExternalId}`
            : " · Nautobot ID: —"}
        </p>
        {d.pendingHostFingerprint ? (
          <p className="rounded border border-amber-800 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            [IDENTIDADE PENDENTE] Confirme o fingerprint na lista de dispositivos antes de
            operações sensíveis.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/dispositivos" className="netops-link">
            Voltar à lista
          </Link>
          {permissoes.podeCriarPlano ? (
            <Link
              href={`/automacao?dispositivo=${encodeURIComponent(d.id)}`}
              className="netops-link"
            >
              Criar plano de automação
            </Link>
          ) : null}
          <Link href="/copiloto" className="netops-link">
            Abrir Copiloto
          </Link>
          <Link href="/incidentes" className="netops-link">
            Anexar evidência a incidente
          </Link>
        </div>
      </header>

      <section className="space-y-4" aria-label="Inventário e backup">
        <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--netops-muted)]">
          Backup e configuração
        </h2>
        <OxidizedNodePainel
          deviceId={d.id}
          conectores={conectoresOxidized}
          podeAtualizar={permissoes.podeAtualizar}
          podeLer={permissoes.podeLerSaidaBruta}
        />
      </section>

      <section className="space-y-4" aria-label="Coleta operacional">
        <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--netops-muted)]">
          Coleta NAPALM
        </h2>
        <NapalmFactsPainel
          deviceId={d.id}
          platformId={d.platformId}
          podeValidar={permissoes.podeValidar}
        />
        <FrescorPainel deviceId={d.id} />
      </section>

      <section className="space-y-4" aria-label="Linha do tempo e diagnóstico">
        <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--netops-muted)]">
          Linha do tempo e diagnóstico
        </h2>
        <LinhaTempoPainel deviceId={d.id} />
        <DiagnosticoPainel deviceId={d.id} />
      </section>
    </div>
  );
}
