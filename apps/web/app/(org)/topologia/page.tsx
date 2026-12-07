/**
 * Topologia (Fase 1 stub) — inventário real + empty state de grafo (Fase 2+).
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { arestasDeVizinhos, agruparSites } from "@/lib/ops/topologia-mapa.js";

export const dynamic = "force-dynamic";

export default async function TopologiaPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "device.read").allowed) return { permitido: false as const };

    const devices = await tx<
      { id: string; name: string; site: string; vendor_id: string; platform_id: string }[]
    >`
      select id, name, site, vendor_id, platform_id from device
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
         and archived_at is null
       order by name asc
       limit 50`;

    const neighbors = await tx<{ device_id: string; neighbors: unknown }[]>`
      select distinct on (device_id) device_id, neighbors
        from device_napalm_neighbors
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
         and outcome = 'sucesso'
       order by device_id, collected_at desc`;

    return {
      permitido: true as const,
      devices,
      neighbors,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para topologia.</p>
      </main>
    );
  }

  const { devices, neighbors } = r.data;
  const porNome = new Map(devices.map((d) => [d.id, d.name]));
  const sites = agruparSites(devices.map((d) => ({ site: d.site, name: d.name })));
  const arestas = neighbors.flatMap((n) =>
    arestasDeVizinhos(n.neighbors).map((peer) => ({
      de: porNome.get(n.device_id) ?? n.device_id,
      para: peer,
    })),
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-6" data-testid="page-topologia">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Topologia</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Sites e adjacências saem do inventário e da última coleta NAPALM. Sem coordenada gravada,
          o mapa geográfico fica vazio.
        </p>
      </header>

      <section className="netops-card space-y-2" data-testid="mapa-geografico" aria-labelledby="mapa-titulo">
        <h2 id="mapa-titulo" className="text-sm font-medium">Mapa geográfico</h2>
        <div className="netops-empty py-8">
          Nenhum site tem latitude e longitude gravadas. O mapa não estima posição.
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="sites-titulo">
        <h2 id="sites-titulo" className="text-sm font-medium">Sites</h2>
        {sites.length === 0 ? (
          <div className="netops-empty">Nenhum dispositivo no inventário deste ambiente.</div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {sites.map((s) => (
              <li key={s.site} className="netops-card space-y-1">
                <p className="font-medium">{s.site}</p>
                <p className="text-sm text-[var(--netops-muted)]">{s.dispositivos} dispositivo(s)</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="arestas-titulo" data-testid="mapa-topologia">
        <h2 id="arestas-titulo" className="text-sm font-medium">Adjacências coletadas</h2>
        {arestas.length === 0 ? (
          <div className="netops-empty">Nenhuma adjacência NAPALM neste ambiente.</div>
        ) : (
          <ul className="space-y-2 text-sm">
            {arestas.map((a) => (
              <li key={`${a.de}-${a.para}`} className="netops-card">
                {a.de} → {a.para}
              </li>
            ))}
          </ul>
        )}
      </section>

      {devices.length === 0 ? (
        <div className="netops-empty">Nenhum dispositivo no inventário deste ambiente.</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--netops-border)]">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-[var(--netops-bg-elevated)] text-[var(--netops-muted)]">
              <tr>
                <th className="px-3 py-2 font-medium">Nome</th>
                <th className="px-3 py-2 font-medium">Site</th>
                <th className="px-3 py-2 font-medium">Vendor</th>
                <th className="px-3 py-2 font-medium">Plataforma</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id} className="border-t border-[var(--netops-border)]">
                  <td className="px-3 py-2">
                    <Link href={`/dispositivos/${d.id}`} className="netops-link">
                      {d.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-[var(--netops-muted)]">{d.site || "—"}</td>
                  <td className="px-3 py-2">{d.vendor_id}</td>
                  <td className="px-3 py-2">{d.platform_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
