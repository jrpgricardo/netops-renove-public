/**
 * T041 · Tela administrativa de ambientes e unidades (FR-002, FR-003).
 *
 * Server Component de leitura — a escrita fica nas rotas, com auditoria
 * transacional. Densidade NOC: tabela única, rótulo textual além da cor.
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";

type Env = { slug: string; name: string; kind: string; status: string };
type Unit = { name: string; status: string };

export default async function AmbientesPage() {
  // A RLS só devolve o escopo ativo da sessão — e só devolve alguma coisa
  // porque withPageScope fixa esse escopo na transação (FR-049).
  const r = await withPageScope(async (tx) => ({
    envs: await tx<Env[]>`select slug, name, kind, status from environment order by name`,
    units: await tx<Unit[]>`select name, status from operational_unit order by name`,
  }));

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  const { envs, units } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-8 p-6 text-[var(--netops-text)]">
      <section className="netops-card space-y-3">
        <h1 className="text-xl font-semibold tracking-tight">Ambientes</h1>
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <thead>
            <tr className="bg-[var(--netops-card)] text-left">
              <th className="border border-[var(--netops-border)] px-3 py-2">Slug (imutável)</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Nome</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Tipo</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {envs.map((e) => (
              <tr key={e.slug}>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{e.slug}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">{e.name}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">{e.kind}</td>
                {/* Rótulo textual sempre presente; cor é reforço, nunca único meio */}
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  [{e.status === "ativo" ? "ATIVO" : "ARQUIVADO"}] {e.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="netops-card space-y-3">
        <h2 className="text-lg font-medium">Unidades operacionais</h2>
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <thead>
            <tr className="bg-[var(--netops-card)] text-left">
              <th className="border border-[var(--netops-border)] px-3 py-2">Nome</th>
              <th className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.name}>
                <td className="border border-[var(--netops-border)] px-3 py-2">{u.name}</td>
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  [{u.status === "ativa" ? "ATIVA" : "ARQUIVADA"}] {u.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
