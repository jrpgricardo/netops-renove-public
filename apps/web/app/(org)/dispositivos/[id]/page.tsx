/**
 * B-044 · Perfil dedicado do dispositivo (galeria slide 09).
 * Leitura sob RLS; painéis operacionais reutilizados da ficha embutida.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { listarConectores } from "@/lib/connectors/registry.js";
import { buscarDispositivo } from "@/lib/devices/registry.js";
import { decide } from "@/lib/rbac/engine.js";
import { DispositivoPerfil } from "./dispositivo-perfil.js";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export default async function DispositivoPerfilPage({ params }: Props) {
  const { id } = await params;

  const r = await withPageScope(async (tx, scope) => {
    const perfil = {
      role: scope.principal.role,
      unitRestriction: scope.principal.unitRestriction,
    };
    if (!decide(perfil, "device.read").allowed) {
      return { permitido: false as const };
    }

    const d = await buscarDispositivo(tx, id);
    if (!d || d.archivedAt) return { permitido: true as const, ausente: true as const };

    let conectoresOxidized: { id: string; kind: string; baseUrl: string }[] = [];
    if (decide(perfil, "connector.read").allowed) {
      const todos = await listarConectores(tx, false);
      conectoresOxidized = todos
        .filter((c) => c.kind === "oxidized" && c.status === "ativo")
        .map((c) => ({ id: c.id, kind: c.kind, baseUrl: c.baseUrl }));
    }

    return {
      permitido: true as const,
      ausente: false as const,
      dispositivo: {
        id: d.id,
        name: d.name,
        managementAddress: d.managementAddress,
        managementPort: d.managementPort,
        vendorId: d.vendorId,
        platformId: d.platformId,
        site: d.site,
        tags: d.tags,
        validationState: d.validationState,
        credentialId: d.credentialId,
        lastValidatedAt: d.lastValidatedAt?.toISOString() ?? null,
        origin: d.origin,
        inventoryState: d.inventoryState,
        serialNumber: d.serialNumber,
        nautobotExternalId: d.nautobotExternalId,
        pendingHostFingerprint: d.pendingHostFingerprint,
        pendingHostFingerprintKind: d.pendingHostFingerprintKind,
      },
      conectoresOxidized,
      permissoes: {
        podeAtualizar: decide(perfil, "device.update").allowed,
        podeValidar: decide(perfil, "device.validate").allowed,
        podeLerSaidaBruta: decide(perfil, "device.raw_output.read").allowed,
        podeCriarPlano: decide(perfil, "automation.plan.create").allowed,
      },
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA DISPOSITIVOS]</p>
      </main>
    );
  }
  if (r.data.ausente) notFound();

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      <p className="text-sm">
        <Link href="/dispositivos" className="netops-link">
          ← Dispositivos
        </Link>
      </p>
      <DispositivoPerfil
        dispositivo={r.data.dispositivo}
        conectoresOxidized={r.data.conectoresOxidized}
        permissoes={r.data.permissoes}
      />
    </main>
  );
}
