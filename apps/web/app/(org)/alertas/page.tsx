/**
 * T171 · Tela de alertas (FR-043, Princípio VI e VII).
 *
 * Três coisas que a tela precisa dizer, e que uma lista comum não diria:
 *
 *   1. **A lacuna.** Alerta cujo evento de auditoria ainda não pôde ser gravado
 *      vem marcado. Apresentá-lo como qualquer outro esconderia exatamente o
 *      período que o operador precisa investigar.
 *   2. **O estado de entrega.** Quem investiga um alerta perdido precisa
 *      distinguir "não houve alerta" de "houve e não chegou".
 *   3. **Rótulo textual além da cor.** Cor sozinha não comunica — nem para quem
 *      não a distingue, nem num terminal, nem numa impressão em preto e branco.
 */
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

type LinhaAlerta = {
  id: string;
  component: string;
  severity: string;
  state: string;
  scope: string;
  runbook_ref: string;
  first_seen_at: Date;
  resolved_at: Date | null;
  audit_pending: boolean;
  delivery_state: string | null;
  delivery_attempts: number;
};

const ROTULO_ESTADO: Record<string, string> = {
  aberto: "[ABERTO]",
  reconhecido: "[RECONHECIDO]",
  resolvido: "[RESOLVIDO]",
};

function rotuloEntrega(estado: string | null, tentativas: number): string {
  switch (estado) {
    case "entregue": return "[ENTREGUE]";
    case "pendente": return `[TENTANDO ${tentativas}]`;
    case "falhou": return `[FALHOU ${tentativas}]`;
    case "desistiu": return `[NÃO ENTREGUE ${tentativas}]`;
    default: return "[SEM DESTINO]";
  }
}

export default async function AlertasPage() {
  const r = await withPageScope(async (tx, scope) => {
    const veredito = decide(
      { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
      "alert.read",
    );
    if (!veredito.allowed) return { permitido: false as const, alertas: [] as LinhaAlerta[] };

    const alertas = await tx<LinhaAlerta[]>`
      select a.id, a.component, a.severity, a.state,
             case when a.org_id is null then 'sistema' else 'organizacao' end as scope,
             a.runbook_ref, a.first_seen_at, a.resolved_at, a.audit_pending,
             d.state as delivery_state, coalesce(d.attempt, 0) as delivery_attempts
        from alert a
        left join lateral (
          select state, attempt from webhook_delivery w
           where w.alert_id = a.id order by w.attempt desc limit 1
        ) d on true
       order by a.first_seen_at desc
       limit 100`;
    return { permitido: true as const, alertas };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA ALERTAS]</p>
      </main>
    );
  }

  const { alertas } = r.data;
  const comLacuna = alertas.filter((a) => a.audit_pending).length;

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6 text-[var(--netops-text)]">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Alertas</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Ocorrências do escopo ativo e da instalação. Alerta de escopo de sistema aparece aqui e
          não sai por webhook de organização nenhuma.
        </p>
      </header>

      {comLacuna > 0 && (
        <p className="rounded-md border border-[var(--netops-border)] bg-[var(--netops-card)] px-3 py-2 font-mono text-sm text-[var(--netops-warn)]">
          [LACUNA NA TRILHA] {comLacuna} alerta(s) ocorreram enquanto a trilha de auditoria estava
          indisponível. O registro entra quando ela voltar, com o intervalo declarado — até lá, a
          trilha tem um buraco conhecido nesse período.
        </p>
      )}

      {alertas.length === 0 ? (
        <div className="netops-card space-y-2" role="status">
          <p className="font-mono text-sm">[NENHUM ALERTA]</p>
          <p className="text-sm text-[var(--netops-muted)]">
            Quando um componente ou conector falhar de forma persistente, o alerta aparece aqui com
            estado de entrega e runbook.
          </p>
        </div>
      ) : (
        <div className="netops-card overflow-x-auto">
        <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
          <caption className="sr-only">
            Alertas do escopo ativo, com estado, escopo, entrega por webhook e runbook
          </caption>
          <thead>
            <tr className="bg-[var(--netops-bg)] text-left">
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Componente</th>
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Escopo</th>
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Primeira ocorrência</th>
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Entrega</th>
              <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Runbook</th>
            </tr>
          </thead>
          <tbody>
            {alertas.map((a) => (
              <tr key={a.id}>
                <th scope="row" className="border border-[var(--netops-border)] px-3 py-2 text-left font-normal">
                  {a.component}
                  {a.severity === "critico" ? " (crítico)" : " (atenção)"}
                </th>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                  {ROTULO_ESTADO[a.state] ?? `[${a.state.toUpperCase()}]`}
                  {a.audit_pending && " [LACUNA]"}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2">
                  {a.scope === "sistema" ? "instalação" : "organização"}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                  {new Date(a.first_seen_at).toISOString().replace("T", " ").slice(0, 19)} UTC
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                  {rotuloEntrega(a.delivery_state, a.delivery_attempts)}
                </td>
                <td className="border border-[var(--netops-border)] px-3 py-2">{a.runbook_ref}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      <nav className="flex flex-wrap gap-4 text-sm" aria-label="Navegação relacionada">
        <a href="/painel" className="netops-link">
          Painel
        </a>
        <a href="/incidentes" className="netops-link">
          Centro de incidentes
        </a>
      </nav>

      <p className="text-xs text-[var(--netops-muted)]">
        <strong>Não entregue</strong> não significa que o alerta sumiu: ele permanece nesta lista com
        o estado da última tentativa. Quem investiga um alerta perdido precisa distinguir “não houve
        alerta” de “houve e não chegou” — as duas coisas pedem ações diferentes (ADR-0011).
      </p>
    </main>
  );
}
