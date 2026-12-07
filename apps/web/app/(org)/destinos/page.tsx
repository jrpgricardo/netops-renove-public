/**
 * Destinos autorizados (camada tenant · ADR-0020).
 *
 * Lista + formulário de host exato. Prefixo/domínio ficam na API — esta tela
 * cobre o caminho Fase B (host de gerência do equipamento).
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";
import { listarDestinos } from "@/lib/destinations/manage.js";
import { DestinoCreateForm } from "./destino-form";
import { DestinosTabela } from "./destinos-tabela";

export const dynamic = "force-dynamic";

export default async function DestinosPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = {
      role: scope.principal.role,
      unitRestriction: scope.principal.unitRestriction,
    };
    if (!decide(perfil, "destination.read").allowed) {
      return { negado: true as const, destinos: [], podeGerir: false };
    }
    const destinos = await listarDestinos(tx);
    return {
      negado: false as const,
      destinos,
      podeGerir: decide(perfil, "destination.manage").allowed,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (r.data.negado) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA DESTINOS AUTORIZADOS]</p>
      </main>
    );
  }

  const { destinos, podeGerir } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Destinos autorizados</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Allowlist do ambiente ativo (camada tenant). Host cadastrado aqui ainda depende da
          allowlist de instalação e do firewall do host — esta tela não aplica nftables.
        </p>
        <p className="font-mono text-xs text-[var(--netops-muted)]">
          [{destinos.length} ENTRADA{destinos.length === 1 ? "" : "S"}] no escopo ativo
        </p>
      </header>

      {podeGerir ? (
        <DestinoCreateForm />
      ) : (
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA GERIR DESTINOS]</p>
      )}

      <DestinosTabela destinos={destinos} podeGerir={podeGerir} />

      {destinos.length === 0 && (
        <p className="font-mono text-sm">
          [NENHUM DESTINO AUTORIZADO] neste par organização e ambiente.
        </p>
      )}
    </main>
  );
}
