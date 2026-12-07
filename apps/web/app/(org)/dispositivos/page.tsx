/**
 * T444 · Dispositivos — cadastro, edição e listagem (FR-007, ADR-0021 UX).
 */
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { listarCatalogo } from "@/lib/devices/catalog.js";
import { listarDispositivos } from "@/lib/devices/registry.js";
import { PRIORIDADE_ESTADO } from "@/lib/devices/states.js";
import { listarConectores } from "@/lib/connectors/registry.js";
import { decide } from "@/lib/rbac/engine.js";
import { DispositivosPainel } from "./dispositivos-painel.js";
import type {
  ConectorNautobotUi,
  CredencialUi,
  DispositivoUi,
  FabricanteUi,
  UnidadeUi,
} from "./types.js";

export const dynamic = "force-dynamic";

export default async function DispositivosPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "device.read").allowed) return { permitido: false as const };

    const dispositivos = await listarDispositivos(tx, false);
    dispositivos.sort(
      (a, b) =>
        (PRIORIDADE_ESTADO[a.validationState as keyof typeof PRIORIDADE_ESTADO] ?? 99) -
        (PRIORIDADE_ESTADO[b.validationState as keyof typeof PRIORIDADE_ESTADO] ?? 99),
    );

    const catalogoRaw = await listarCatalogo(tx);
    const catalogo: FabricanteUi[] = catalogoRaw.map((f) => ({
      id: f.id,
      name: f.name,
      platforms: f.platforms.map((p) => ({
        id: p.id,
        defaultPort: p.defaultPort,
        implementationPhase: p.implementationPhase,
        authMethods: [...p.authMethods],
      })),
    }));

    let unidades: UnidadeUi[] = [];
    if (decide(perfil, "unit.read").allowed) {
      unidades = await tx<UnidadeUi[]>`
        select id, name from operational_unit
         where org_id = ${scope.orgId} and status = 'ativa'
         order by name`;
    }

    let credenciais: CredencialUi[] = [];
    if (decide(perfil, "credential.read").allowed) {
      credenciais = await tx<CredencialUi[]>`
        select id, alias from credential
         where status = 'ativa'
         order by alias`;
    }

    const serializados: DispositivoUi[] = dispositivos.map((d) => ({
      id: d.id,
      name: d.name,
      managementAddress: d.managementAddress,
      managementPort: d.managementPort,
      vendorId: d.vendorId,
      platformId: d.platformId,
      site: d.site,
      operationalUnitId: d.operationalUnitId,
      tags: d.tags,
      origin: d.origin,
      inventoryState: d.inventoryState,
      serialNumber: d.serialNumber,
      nautobotExternalId: d.nautobotExternalId,
      validationState: d.validationState,
      credentialId: d.credentialId,
      lastValidatedAt: d.lastValidatedAt?.toISOString() ?? null,
      pendingHostFingerprint: d.pendingHostFingerprint,
      pendingHostFingerprintKind: d.pendingHostFingerprintKind,
      knownHostFingerprint: d.knownHostFingerprint,
    }));

    let conectoresNautobot: ConectorNautobotUi[] = [];
    let conectoresOxidized: ConectorNautobotUi[] = [];
    if (decide(perfil, "connector.read").allowed) {
      const todos = await listarConectores(tx, false);
      conectoresNautobot = todos
        .filter((c) => c.kind === "nautobot" && c.status === "ativo")
        .map((c) => ({ id: c.id, kind: c.kind, baseUrl: c.baseUrl }));
      conectoresOxidized = todos
        .filter((c) => c.kind === "oxidized" && c.status === "ativo")
        .map((c) => ({ id: c.id, kind: c.kind, baseUrl: c.baseUrl }));
    }

    return {
      permitido: true as const,
      dispositivos: serializados,
      catalogo,
      unidades,
      credenciais,
      conectoresNautobot,
      conectoresOxidized,
      permissoes: {
        podeCadastrar: decide(perfil, "device.create").allowed,
        podeAtualizar: decide(perfil, "device.update").allowed,
        podeArquivar: decide(perfil, "device.archive").allowed,
        podeValidar: decide(perfil, "device.validate").allowed,
        podeConfirmarIdentidade: decide(perfil, "device.host_identity.confirm").allowed,
        podeLerSaidaBruta: decide(perfil, "device.raw_output.read").allowed,
        podeSincronizar: decide(perfil, "connector.sync").allowed,
        podeLerSync: decide(perfil, "sync.read").allowed,
        podeResolverReconciliacao: decide(perfil, "reconciliation.candidate.resolve").allowed,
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

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 text-[var(--netops-text)] md:p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Dispositivos</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Cadastro manual pendente de reconciliação. Dispare validação somente-leitura quando a
          credencial estiver vinculada. Ações de cadastro ficam sob «Cadastro»; o perfil dedicado
          concentra leitura operacional.
        </p>
      </header>

      <DispositivosPainel
        dispositivosIniciais={r.data.dispositivos}
        catalogo={r.data.catalogo}
        credenciais={r.data.credenciais}
        unidades={r.data.unidades}
        conectoresNautobot={r.data.conectoresNautobot}
        conectoresOxidized={r.data.conectoresOxidized}
        permissoes={r.data.permissoes}
      />
    </main>
  );
}
