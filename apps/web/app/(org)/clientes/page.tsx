/**
 * Clientes (mockup NetworkAI) — organização e ambientes reais do escopo.
 * Contagens de dispositivo só no ambiente ativo: a RLS não deixa ver o outro.
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { CadastroAmbiente } from "./cadastro-ambiente";

export const dynamic = "force-dynamic";

export default async function ClientesPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "device.read").allowed) return { permitido: false as const };
    const podeCadastrar = decide(perfil, "environment.create").allowed;

    const [org] = await tx<{ name: string; slug: string; status: string }[]>`
      select name, slug, status from organization where id = ${scope.orgId}`;
    const ambientes = await tx<{ id: string; name: string; slug: string; kind: string; status: string }[]>`
      select id, name, slug, kind, status from environment
       where org_id = ${scope.orgId}
       order by name`;
    const [disp] = await tx<{ n: string }[]>`
      select count(*)::text as n from device
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
         and archived_at is null`;
    const podeIncidentes = decide(perfil, "incident.read").allowed;
    const [inc] = podeIncidentes
      ? await tx<{ n: string }[]>`
          select count(*)::text as n from ops_incident
           where org_id = ${scope.orgId}
             and environment_id = ${scope.environmentId}
             and state <> 'encerrado'`
      : [{ n: "" }];

    return {
      permitido: true as const,
      org: org ?? null,
      ambientes,
      dispositivos: Number(disp?.n ?? 0),
      incidentes: podeIncidentes ? Number(inc?.n ?? 0) : null,
      ambienteAtivo: scope.environmentId,
      podeCadastrar,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-3xl p-4 md:p-6">
        <p className="text-sm text-[var(--netops-muted)]">Seu perfil não lê o inventário deste escopo.</p>
      </main>
    );
  }

  const { org, ambientes, dispositivos, incidentes, ambienteAtivo, podeCadastrar } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 text-[var(--netops-text)] md:p-6" data-testid="page-clientes">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Clientes</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Organização autorizada neste login. Números são do ambiente ativo; os demais ambientes
          aparecem só com nome e tipo.
        </p>
      </header>

      {org ? (
        <article className="netops-card space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            Cliente atual
          </p>
          <h2 className="text-lg font-semibold">{org.name}</h2>
          <p className="text-sm text-[var(--netops-muted)]">
            {org.slug} · {org.status}
          </p>
          <p className="text-sm">
            {dispositivos} dispositivo(s) no ambiente ativo
            {incidentes !== null ? ` · ${incidentes} incidente(s) aberto(s)` : ""}
          </p>
          <p>
            <Link href="/painel" className="netops-link text-sm">
              Abrir Hoje
            </Link>
          </p>
        </article>
      ) : (
        <div className="netops-empty">Nenhuma organização visível neste escopo.</div>
      )}

      <section className="space-y-3" aria-labelledby="ambientes-titulo">
        <h2 id="ambientes-titulo" className="text-sm font-medium">
          Ambientes
        </h2>
        {ambientes.length === 0 ? (
          <div className="netops-empty">Nenhum ambiente nesta organização.</div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {ambientes.map((a) => {
              const ativo = a.id === ambienteAtivo;
              return (
                <li key={a.id} className="netops-card space-y-1" data-testid={ativo ? "cliente-ambiente-ativo" : undefined}>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-sm text-[var(--netops-muted)]">
                    {a.kind} · {a.status}
                    {ativo ? " · ambiente ativo" : ""}
                  </p>
                  {ativo ? (
                    <p className="text-sm">{dispositivos} dispositivo(s)</p>
                  ) : (
                    <p className="text-sm text-[var(--netops-muted)]">
                      Troque o escopo para ver os números deste ambiente.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {podeCadastrar ? (
        <CadastroAmbiente />
      ) : (
        <p className="text-sm text-[var(--netops-muted)]">
          Cadastro de ambiente fica com quem tem permissão de criar ambiente.
        </p>
      )}
    </main>
  );
}
