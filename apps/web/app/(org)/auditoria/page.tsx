/**
 * T050 · Tela administrativa de auditoria (FR-015).
 *
 * Filtros persistentes e visíveis (Princípio VII): eles vivem na URL, não em
 * estado de componente. Quem está em turno precisa poder recarregar, voltar e
 * mandar o link do que está vendo para o colega sem que o recorte se perca —
 * um filtro que só existe na memória do navegador some no momento em que a
 * investigação vira conversa.
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { auditFilter, queryAudit } from "@/lib/audit/query.js";
import { decide } from "@/lib/rbac/engine.js";
import { ExportarAuditoriaBotao } from "./exportar-botao.js";

type Busca = Record<string, string | string[] | undefined>;

const primeiro = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v || undefined;

export default async function AuditoriaPage({
  searchParams,
}: {
  searchParams: Promise<Busca>;
}) {
  const q = await searchParams;
  const bruto = {
    from: primeiro(q.from),
    to: primeiro(q.to),
    actorId: primeiro(q.actor_id),
    action: primeiro(q.action),
    ...(primeiro(q.limit) ? { limit: Number(primeiro(q.limit)) } : {}),
  };
  const parsed = auditFilter.safeParse(bruto);

  const r = await withPageScope(async (tx, scope) => {
    // A tela repete a checagem da rota de propósito: renderizar a trilha é
    // leitura de dado sensível, e a autorização não pode depender de a página
    // ter sido alcançada só pelo menu.
    const veredito = decide(
      { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
      "audit.read",
    );
    if (!veredito.allowed) return { negado: true as const };
    const podeExportar = decide(
      { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
      "audit.export",
    ).allowed;
    if (!parsed.success) {
      return { negado: false as const, invalido: true as const, eventos: [], podeExportar };
    }
    return {
      negado: false as const,
      invalido: false as const,
      eventos: await queryAudit(tx, parsed.data),
      podeExportar,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (r.data.negado) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA A TRILHA]</p>
        <p className="mt-2 text-sm text-[var(--netops-muted)]">
          A consulta da auditoria é restrita a Administrador da Plataforma, Gestor e Engenheiro.
        </p>
      </main>
    );
  }

  const { eventos, invalido, podeExportar } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6 text-[var(--netops-text)]">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Trilha de auditoria</h1>
          <p className="text-sm text-[var(--netops-muted)]">
            Somente-adição. Nenhum registro pode ser alterado ou removido pela aplicação (FR-014).
          </p>
        </div>
        {podeExportar ? (
          <ExportarAuditoriaBotao
            {...(bruto.from ? { from: bruto.from } : {})}
            {...(bruto.to ? { to: bruto.to } : {})}
            {...(bruto.action ? { action: bruto.action } : {})}
            {...(bruto.actorId ? { actorId: bruto.actorId } : {})}
          />
        ) : null}
      </header>

      {/* Filtros por GET: o recorte fica na URL e sobrevive a recarga e a
          compartilhamento do link. */}
      <form method="get" className="netops-card flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-[var(--netops-muted)]">De (ISO 8601)</span>
          <input
            type="text"
            name="from"
            defaultValue={bruto.from ?? ""}
            placeholder="2026-01-01T00:00:00.000Z"
            className="w-56 border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[var(--netops-muted)]">Até (ISO 8601)</span>
          <input
            type="text"
            name="to"
            defaultValue={bruto.to ?? ""}
            className="w-56 border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[var(--netops-muted)]">Ação</span>
          <input
            type="text"
            name="action"
            defaultValue={bruto.action ?? ""}
            placeholder="auth.login"
            className="w-48 border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[var(--netops-muted)]">Ator (uuid)</span>
          <input
            type="text"
            name="actor_id"
            defaultValue={bruto.actorId ?? ""}
            className="w-72 border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1 font-mono"
          />
        </label>
        <button
          type="submit"
          className="rounded border border-[var(--netops-border)] bg-[var(--netops-accent-strong)] px-3 py-1 text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
        >
          Filtrar
        </button>
        <a href="/auditoria" className="netops-link px-2 py-1 text-sm">
          Limpar
        </a>
      </form>

      {invalido ? (
        <p className="font-mono text-sm">
          [FILTRO INVÁLIDO] Verifique o formato das datas (ISO 8601) e do identificador de ator.
        </p>
      ) : (
        <>
          <p className="font-mono text-xs text-[var(--netops-muted)]">
            [{eventos.length} REGISTRO{eventos.length === 1 ? "" : "S"}] no escopo ativo
            {eventos.length === (parsed.success ? parsed.data.limit : 0)
              ? " — limite atingido, estreite o período"
              : ""}
          </p>

          <div
            className="netops-card overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Tabela de eventos de auditoria, rolável na horizontal"
          >
            <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
              <thead>
                <tr className="bg-[var(--netops-card)] text-left">
                  <th className="border border-[var(--netops-border)] px-3 py-2">Horário (UTC)</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Ação</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Resultado</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Ator</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Alvo</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Correlação</th>
                  <th className="border border-[var(--netops-border)] px-3 py-2">Parâmetros mascarados</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((e) => (
                  <tr key={e.id}>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono whitespace-nowrap">
                      {e.occurred_at.toISOString()}
                    </td>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{e.action}</td>
                    {/* Rótulo textual do resultado; cor nunca é o único meio. */}
                    <td className="border border-[var(--netops-border)] px-3 py-2">
                      [{e.outcome.toUpperCase()}] {e.outcome}
                    </td>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                      {e.actor_id ?? "—"}
                    </td>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                      {e.target_type ? `${e.target_type}:${e.target_id ?? "—"}` : "—"}
                    </td>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                      {e.correlation_id}
                    </td>
                    <td className="border border-[var(--netops-border)] px-3 py-2 font-mono text-xs">
                      {JSON.stringify(e.params_masked)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {eventos.length === 0 && (
            <p className="font-mono text-sm">
              [NENHUM REGISTRO] no escopo e período selecionados. Isso não significa que não houve
              atividade em outros ambientes — a trilha é sempre lida no escopo ativo.
            </p>
          )}
        </>
      )}
    </main>
  );
}
