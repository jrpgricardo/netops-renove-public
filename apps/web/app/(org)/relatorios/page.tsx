/**
 * Fase 3 — Relatórios PRD §10: cobertura, mudanças e automação (dados reais sob RLS).
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import {
  lerRelatorioAutomacao,
  lerRelatorioCobertura,
  lerRelatorioMudancas,
} from "@/lib/ops/relatorios.js";
import { DonutChart } from "@/components/dashboard/donut";
import {
  COR_AUSENCIA,
  COR_OK,
  JANELA_MUDANCAS_DIAS,
  corFatia,
  janelaDias,
  resumirPlanosEmCurso,
} from "@/lib/ops/painel.js";

export const dynamic = "force-dynamic";

export default async function RelatoriosPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "audit.read").allowed) return { permitido: false as const };

    const { de, ate } = janelaDias(JANELA_MUDANCAS_DIAS);
    const cobertura = await lerRelatorioCobertura(tx);
    const mudancas = await lerRelatorioMudancas(tx, { de, ate });
    const automacao = await lerRelatorioAutomacao(tx, { de, ate });

    const [auditCount] = await tx<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
         and occurred_at >= now() - interval '7 days'`;

    return {
      permitido: true as const,
      cobertura,
      mudancas,
      automacao,
      audit7d: Number(auditCount?.n ?? 0),
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para relatórios.</p>
      </main>
    );
  }

  const { cobertura, mudancas, automacao, audit7d } = r.data;
  const pctOxidized =
    cobertura.dispositivos > 0
      ? Math.round((cobertura.comVinculoOxidized / cobertura.dispositivos) * 100)
      : null;

  const planos = resumirPlanosEmCurso(automacao.planosPorStatus);
  const coberturaFatias = [
    { chave: "napalm", rotulo: "Com NAPALM", valor: cobertura.comColetaNapalm, cor: COR_OK },
    {
      chave: "sem_napalm",
      rotulo: "Sem NAPALM",
      valor: Math.max(0, cobertura.dispositivos - cobertura.comColetaNapalm),
      cor: COR_AUSENCIA,
    },
  ];
  const oxidizedFatias = [
    { chave: "ox", rotulo: "Com Oxidized", valor: cobertura.comVinculoOxidized, cor: "#2563eb" },
    {
      chave: "sem",
      rotulo: "Sem vínculo",
      valor: Math.max(0, cobertura.dispositivos - cobertura.comVinculoOxidized),
      cor: COR_AUSENCIA,
    },
  ];
  const autoFatias = automacao.planosPorStatus.map((p, i) => ({
    chave: p.status,
    rotulo: p.status,
    valor: p.total,
    cor: corFatia(p.status, i),
  }));

  return (
    <main className="mx-auto max-w-6xl space-y-8 p-4 md:p-6" data-testid="page-relatorios">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Relatórios</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Cobertura, mudanças e automação dos últimos 7 dias — contagens locais sob RLS.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="netops-card">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            Dispositivos
          </h2>
          <p className="netops-kpi-value">{cobertura.dispositivos}</p>
          <p className="text-sm text-[var(--netops-muted)]">
            {cobertura.dadosIncompletos} incompleto(s)
          </p>
        </article>
        <article className="netops-card" data-testid="relatorio-mudancas">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            Mudanças em curso
          </h2>
          <p className="netops-kpi-value">{planos.planosEmCurso}</p>
          <p className="text-sm text-[var(--netops-muted)]">
            {planos.planosEmExecucao} em execução · agora
          </p>
          <p className="text-sm text-[var(--netops-muted)]">
            Registradas · 7 dias: {mudancas.total} ({mudancas.altoRisco} alto risco)
          </p>
        </article>
        <article className="netops-card">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            Taxa automação
          </h2>
          <p className="netops-kpi-value">
            {automacao.taxaSucessoPercent === null ? "—" : `${automacao.taxaSucessoPercent}%`}
          </p>
          <p className="text-sm text-[var(--netops-muted)]">
            {automacao.sucessos}/{automacao.execucoes} sucesso
          </p>
        </article>
        <article className="netops-card">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            Auditoria (7d)
          </h2>
          <p className="netops-kpi-value">{audit7d}</p>
          <p className="text-sm">
            <Link href="/auditoria" className="netops-link">
              Abrir trilha
            </Link>
          </p>
        </article>
      </div>

      <section className="space-y-3" aria-labelledby="cob-titulo">
        <h2 id="cob-titulo" className="text-lg font-semibold">
          Cobertura
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="netops-card space-y-3">
            <h3 className="text-sm font-medium">Coleta NAPALM</h3>
            <DonutChart fatias={coberturaFatias} ariaLabel="Cobertura NAPALM" />
          </article>
          <article className="netops-card space-y-3">
            <h3 className="text-sm font-medium">
              Oxidized {pctOxidized === null ? "" : `(${pctOxidized}%)`}
            </h3>
            <DonutChart fatias={oxidizedFatias} ariaLabel="Cobertura Oxidized" />
            <ul className="grid grid-cols-2 gap-2 text-sm text-[var(--netops-muted)]">
              <li>Nautobot: {cobertura.sincronizadosNautobot}</li>
              <li>Com credencial: {cobertura.comCredencial}</li>
              <li>Falha NAPALM recente: {cobertura.comFalhaNapalmRecente}</li>
              <li>Incompletos: {cobertura.dadosIncompletos}</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="mud-titulo">
        <h2 id="mud-titulo" className="text-lg font-semibold">
          Mudanças por site · últimos 7 dias
        </h2>
        {mudancas.porSite.length === 0 ? (
          <div className="netops-empty">
            Nenhuma mudança registrada nos últimos 7 dias.
            {planos.planosEmCurso > 0 ? (
              <span className="mt-2 block">
                {planos.planosEmCurso} plano(s) em curso agora ({planos.planosEmExecucao} em
                execução). Esse número é um snapshot e não entra nesta janela.
              </span>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--netops-border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--netops-bg-elevated)] text-[var(--netops-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Site</th>
                  <th className="px-3 py-2 font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {mudancas.porSite.map((s) => (
                  <tr key={s.chave} className="border-t border-[var(--netops-border)]">
                    <td className="px-3 py-2">{s.chave}</td>
                    <td className="px-3 py-2 tabular-nums">{s.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="auto-titulo">
        <h2 id="auto-titulo" className="text-lg font-semibold">
          Automação — planos por status
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="netops-card">
            {autoFatias.length === 0 || autoFatias.every((f) => f.valor === 0) ? (
              <div className="netops-empty py-6">Sem planos no escopo.</div>
            ) : (
              <DonutChart fatias={autoFatias} ariaLabel="Planos por status" />
            )}
          </article>
          <article className="netops-card space-y-2 text-sm">
            <p>
              Execuções (7d): <strong>{automacao.execucoes}</strong>
            </p>
            <p>
              Sucessos: <strong>{automacao.sucessos}</strong> · Falhas:{" "}
              <strong>{automacao.falhas}</strong>
            </p>
            <p>
              Duração média:{" "}
              <strong>
                {automacao.duracaoMediaMs === null
                  ? "—"
                  : `${Math.round(automacao.duracaoMediaMs / 1000)}s`}
              </strong>
            </p>
            <p>
              <Link href="/automacao" className="netops-link">
                Abrir automação
              </Link>
              {" · "}
              <Link href="/painel" className="netops-link">
                Dashboard
              </Link>
            </p>
          </article>
        </div>
      </section>
    </main>
  );
}
