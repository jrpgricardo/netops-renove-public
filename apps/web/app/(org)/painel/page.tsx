/**
 * 0062 · Painel operacional (PRD §7) + Fase 2 densidade NOC (mockups 04/01).
 * Contagens e listas locais sob RLS; seções omitidas sem permissão.
 * Sem métricas inventadas — empty states elegantes quando não há dados.
 */
import Link from "next/link";
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";
import { lerPainelOperacional } from "@/lib/ops/painel.js";
import { lerSerieColeta } from "@/lib/ops/serie-coleta.js";
import { listarConectores } from "@/lib/connectors/registry.js";
import {
  IconAlerts,
  IconChanges,
  IconDevices,
  IconIncidents,
  KpiCard,
} from "@/components/dashboard/kpi-card";
import { DonutChart } from "@/components/dashboard/donut";
import { SeverityBars } from "@/components/dashboard/severity-bars";
import { EventosRecentes } from "@/components/dashboard/eventos";
import { IncidentesTable, MudancasTable } from "@/components/dashboard/tables";
import { TopologiaResumo } from "@/components/dashboard/topologia-resumo";
import { BackupPanel } from "@/components/dashboard/backup-panel";
import { AssistentePainel } from "@/components/dashboard/assistente-painel";
import { Sparkline } from "@/components/dashboard/sparkline";

export const dynamic = "force-dynamic";

export default async function PainelPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    const podeDispositivos = decide(perfil, "device.read").allowed;
    const podeIncidentes = decide(perfil, "incident.read").allowed;
    const podeAutomacao = decide(perfil, "automation.plan.read").allowed;
    const podeBatfish = decide(perfil, "batfish.read").allowed;
    const podeConectores = decide(perfil, "connector.read").allowed;
    const podeSaude = decide(perfil, "health.read").allowed;
    const podeAlertas = decide(perfil, "alert.read").allowed;
    const podeCopiloto = decide(perfil, "copilot.query").allowed;

    let painel =
      podeDispositivos || podeIncidentes || podeAutomacao || podeBatfish || podeAlertas
        ? await lerPainelOperacional(tx)
        : null;

    const serieColeta = podeDispositivos ? await lerSerieColeta(tx) : [];

    const conectores = podeConectores ? await listarConectores(tx) : [];
    const conectoresAtivos = conectores.filter((c) => c.status === "ativo").length;

    const [org] = await tx<{ name: string }[]>`
      select name from organization where id = ${scope.orgId}`;
    const [env] = await tx<{ name: string }[]>`
      select name from environment where id = ${scope.environmentId}`;

    // B-027: leitor não vê intent_text (mesmo critério de toPlanResponse).
    if (painel && scope.principal.role === "leitor") {
      painel = {
        ...painel,
        mudancasEmAndamento: painel.mudancasEmAndamento.map((m) => ({
          ...m,
          intentText: null,
        })),
      };
    }

    return {
      escopoLabel: `${org?.name ?? "—"} · ${env?.name ?? "—"}`,
      podeDispositivos,
      podeIncidentes,
      podeAutomacao,
      podeBatfish,
      podeConectores,
      podeSaude,
      podeAlertas,
      podeCopiloto,
      painel,
      conectoresTotal: conectores.length,
      conectoresAtivos,
      serieColeta,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;

  const d = r.data;
  const vazio =
    !d.podeDispositivos &&
    !d.podeIncidentes &&
    !d.podeAutomacao &&
    !d.podeBatfish &&
    !d.podeConectores &&
    !d.podeSaude &&
    !d.podeAlertas;

  if (vazio) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA O PAINEL]</p>
      </main>
    );
  }

  const p = d.painel;
  const c = p?.cobertura;
  const pctOxidized =
    c && c.dispositivos > 0
      ? Math.round((c.comVinculoOxidized / c.dispositivos) * 100)
      : null;
  const pctColeta =
    c && c.dispositivos > 0
      ? Math.round((c.comColetaNapalm / c.dispositivos) * 100)
      : null;

  const agora = new Date();
  const dataLabel = agora.toLocaleString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Campo_Grande",
  });

  return (
    <div
      className="flex gap-4 p-4 md:p-6"
      data-testid="page-painel"
    >
      <main className="min-w-0 flex-1 space-y-6 text-[var(--netops-text)]">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Dashboard</h1>
            <p className="text-sm text-[var(--netops-muted)]">
              Visão geral do ambiente e operações em andamento.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--netops-muted)]">
            <span className="hidden sm:inline capitalize">{dataLabel}</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              Escopo ativo
            </span>
            <span
              className="rounded-md border border-[var(--netops-border)] px-2 py-1"
              title="A variação de incidentes e alertas compara com as 24 horas anteriores. Mudanças em curso é um snapshot."
            >
              Variação 24 h
            </span>
            {d.podeAutomacao ? (
              <Link href="/mudancas" className="netops-btn-primary">
                + Nova mudança
              </Link>
            ) : null}
          </div>
        </header>

        <section
          className="grid grid-cols-2 gap-3 xl:grid-cols-4"
          aria-label="Indicadores do escopo"
        >
          {d.podeDispositivos && c && p ? (
            <KpiCard
              titulo="Dispositivos"
              valor={c.dispositivos}
              {...(pctColeta !== null ? { detalhe: `${pctColeta}% com coleta` } : {})}
              href="/dispositivos"
              linkLabel="Abrir inventário"
              icon={<IconDevices />}
              tone="green"
              variacao={p.variacao.dispositivos}
            />
          ) : null}
          {d.podeIncidentes && p ? (
            <KpiCard
              titulo="Incidentes"
              valor={p.incidentesAbertos}
              detalhe={
                p.incidentesCriticos > 0
                  ? `${p.incidentesCriticos} crítico(s)`
                  : "nenhum crítico"
              }
              href="/incidentes"
              linkLabel="Ver incidentes"
              icon={<IconIncidents />}
              tone="red"
              variacao={p.variacao.incidentes}
            />
          ) : null}
          {d.podeAutomacao && p ? (
            <KpiCard
              titulo="Mudanças em curso"
              valor={p.planosEmCurso}
              detalhe={`${p.planosEmExecucao} em execução · agora`}
              serieLabel={`${p.mudancas7d} registrada(s) · 7 dias`}
              href="/mudancas"
              linkLabel="Ver mudanças"
              icon={<IconChanges />}
              tone="blue"
            />
          ) : null}
          {d.podeAlertas && p ? (
            <KpiCard
              titulo="Alertas"
              valor={p.alertasAbertos}
              detalhe={
                p.alertasAlta > 0 ? `${p.alertasAlta} de alta severidade` : "sem críticos"
              }
              href="/alertas"
              linkLabel="Abrir alertas"
              icon={<IconAlerts />}
              tone="amber"
              variacao={p.variacao.alertas}
            />
          ) : null}
        </section>

        {d.podeDispositivos ? (
          <section className="netops-card space-y-2" aria-labelledby="tendencia-titulo">
            <h2 id="tendencia-titulo" className="text-sm font-medium">
              Tendência de coleta
            </h2>
            <p className="text-xs text-[var(--netops-muted)]">
              Sucesso NAPALM por dia, últimos 14 dias. Só entram dias com coleta registrada.
            </p>
            <Sparkline pontos={d.serieColeta} />
          </section>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-3">
          {d.podeDispositivos && p ? (
            <section className="netops-card min-w-0 space-y-3" aria-labelledby="saude-titulo">
              <h2 id="saude-titulo" className="text-sm font-medium">
                Saúde do ambiente
              </h2>
              <DonutChart fatias={p.saudeAmbiente} ariaLabel="Saúde do ambiente" />
            </section>
          ) : null}

          {d.podeIncidentes && p ? (
            <section className="netops-card space-y-3" aria-labelledby="sev-titulo">
              <h2 id="sev-titulo" className="text-sm font-medium">
                Incidentes por severidade
              </h2>
              <SeverityBars fatias={p.incidentesPorSeveridade} ariaLabel="Incidentes por severidade" />
            </section>
          ) : null}

          {d.podeIncidentes && p ? (
            <section className="netops-card space-y-3" aria-labelledby="evt-titulo">
              <div className="flex items-center justify-between gap-2">
                <h2 id="evt-titulo" className="text-sm font-medium">
                  Eventos recentes
                </h2>
                <Link href="/incidentes" className="text-xs netops-link">
                  Ver todos
                </Link>
              </div>
              <EventosRecentes items={p.eventosRecentes} />
            </section>
          ) : null}
        </div>

        <div className="grid gap-4 2xl:grid-cols-2">
          {d.podeIncidentes && p ? (
            <section className="netops-card min-w-0 space-y-3" aria-labelledby="inc-tab-titulo">
              <div className="flex items-center justify-between gap-2">
                <h2 id="inc-tab-titulo" className="text-sm font-medium">
                  Incidentes em andamento
                </h2>
                <Link href="/incidentes" className="text-xs netops-link">
                  Ver todos
                </Link>
              </div>
              <IncidentesTable items={p.incidentesEmAndamento} />
            </section>
          ) : null}

          {d.podeAutomacao && p ? (
            <section className="netops-card min-w-0 space-y-3" aria-labelledby="mud-tab-titulo">
              <div className="flex items-center justify-between gap-2">
                <h2 id="mud-tab-titulo" className="text-sm font-medium">
                  Mudanças em andamento
                </h2>
                <Link href="/mudancas" className="text-xs netops-link">
                  Ver todos
                </Link>
              </div>
              <MudancasTable items={p.mudancasEmAndamento} />
            </section>
          ) : null}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {d.podeDispositivos && p ? (
            <section className="netops-card min-w-0 space-y-3" aria-labelledby="fab-titulo">
              <h2 id="fab-titulo" className="text-sm font-medium">
                Dispositivos por fabricante
              </h2>
              <DonutChart
                fatias={p.dispositivosPorFabricante}
                ariaLabel="Dispositivos por fabricante"
              />
            </section>
          ) : null}

          {d.podeDispositivos && p ? (
            <section className="netops-card space-y-3" aria-labelledby="topo-titulo">
              <h2 id="topo-titulo" className="text-sm font-medium">
                Topologia do ambiente
              </h2>
              <TopologiaResumo sites={p.topologiaSites} />
            </section>
          ) : null}

          {d.podeDispositivos && p ? (
            <section className="netops-card space-y-3" aria-labelledby="bkp-titulo">
              <h2 id="bkp-titulo" className="text-sm font-medium">
                Status de backup
              </h2>
              <BackupPanel
                status={p.backupStatus}
                ultimos={p.ultimosBackups}
                pctVinculo={pctOxidized}
              />
            </section>
          ) : null}
        </div>

        {(d.podeConectores || d.podeBatfish || d.podeSaude) && (
          <section className="netops-card space-y-2" aria-labelledby="atalhos-titulo">
            <h2 id="atalhos-titulo" className="text-sm font-medium">
              Saúde e atalhos
            </h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {d.podeConectores ? (
                <li>
                  <Link href="/conectores" className="netops-link">
                    Conectores ({d.conectoresAtivos}/{d.conectoresTotal} ativos)
                  </Link>
                </li>
              ) : null}
              {d.podeBatfish && p ? (
                <li>
                  <Link href="/batfish" className="netops-link">
                    Batfish ({p.batfishNaoSucesso} sem sucesso)
                  </Link>
                </li>
              ) : null}
              {d.podeSaude ? (
                <li>
                  <Link href="/saude" className="netops-link">
                    Saúde da plataforma
                  </Link>
                </li>
              ) : null}
              {d.podeDispositivos && c && c.comFalhaNapalmRecente > 0 ? (
                <li className="text-[var(--netops-warn)]">
                  {c.comFalhaNapalmRecente} falha(s) NAPALM recente(s)
                </li>
              ) : null}
            </ul>
          </section>
        )}
      </main>

      <AssistentePainel escopoLabel={d.escopoLabel} permitido={d.podeCopiloto} />
    </div>
  );
}
