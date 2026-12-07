import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { decide } from "@/lib/rbac/engine.js";
import { metricasDeConectores, metricasDeDispositivos, metricasDeReconciliacao, relatorioDoPeriodo } from "@/lib/observability/metrics.js";
import { JANELA_8X5, JANELA_24X7, type Janela } from "@/lib/observability/availability.js";

/**
 * T215 · Disponibilidade na janela acordada (FR-038, FR-041, SC-008, SC-012).
 *
 * `relatorioDoPeriodo` calculava tudo — janela, orçamento de erro, exclusão por
 * manutenção declarada — e **não tinha consumidor**. Uma meta que ninguém
 * consegue consultar não é acompanhada, e SC-012 promete 99,9% na janela
 * acordada a quem precisa poder conferir.
 *
 * Sob `health.read`: quem lê a saúde dos componentes é quem precisa saber se a
 * meta está sendo cumprida. Não é permissão nova — é a mesma pergunta, num
 * horizonte maior que o instante.
 *
 * A janela vem do **fuso da organização** (ADR-0012). Ela viaja junto do
 * resultado: uma mudança futura de janela ou de fuso não pode reinterpretar o
 * que já foi medido.
 *
 * T336 · As métricas por conector (FR-046) saem por aqui, e **em bloco
 * separado**. A rota é onde a disponibilidade já é publicada, e é onde quem
 * acompanha a meta vai procurar — publicá-las noutro lugar criaria uma segunda
 * tela que ninguém abre.
 *
 * Separadas porque um conector do cliente fora do ar **não pode** fazer a meta
 * da instalação cair. Somá-los ao mesmo número faria a plataforma pagar pelo
 * servidor de terceiro e — pior — daria a alguém o incentivo de desligar a
 * verificação para "melhorar a disponibilidade".
 *
 * Sob `connector.read`, e não sob `health.read`: o endereço de um Nautobot é,
 * por si só, informação sobre a rede do cliente. Quem acompanha a meta da
 * plataforma não recebe automaticamente o inventário de conectores dela.
 */
const DIAS_PADRAO = 30;
const DIAS_MAXIMO = 366;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "health.read");
    if (negado) return negado;

    const params = new URL(request.url).searchParams;
    const dias = Number(params.get("dias") ?? DIAS_PADRAO);
    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAXIMO) {
      throw new DomainError(422, "periodo_invalido");
    }

    // `24x7` é opt-in explícito porque a diferença NÃO é cosmética: 99,9% em
    // 8x5 são cerca de 13 minutos por trimestre; em 24x7, cerca de 2. O mesmo
    // número, uma exigência seis vezes maior (ADR-0012).
    const vinteQuatroPorSete = params.get("janela") === "24x7";

    const [org] = await tx<{ timezone: string }[]>`
      select timezone from organization where id = current_org()`;
    const janela: Janela = {
      ...(vinteQuatroPorSete ? JANELA_24X7 : JANELA_8X5),
      fuso: org?.timezone ?? "America/Sao_Paulo",
    };

    const ate = new Date();
    const de = new Date(ate.getTime() - dias * 86_400_000);
    const r = await relatorioDoPeriodo(tx, { de, ate }, janela);

    // Permissão PRÓPRIA. Sem ela, o bloco simplesmente não vem — e vem ausente,
    // não vazio: `[]` diria "nenhum conector registrado", que é outra afirmação.
    const podeVerConectores = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "connector.read",
    ).allowed;
    const conectores = podeVerConectores
      ? await metricasDeConectores(tx, { de, ate })
      : null;

    const podeVerDispositivos = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "device.read",
    ).allowed;
    const dispositivos = podeVerDispositivos
      ? await metricasDeDispositivos(tx, { de, ate })
      : null;

    const podeVerReconciliacao = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "sync.read",
    ).allowed;
    const reconciliacao = podeVerReconciliacao
      ? await metricasDeReconciliacao(tx)
      : null;

    return NextResponse.json(
      {
        period: { from: de, to: ate, days: dias },
        window: {
          days_of_week: janela.dias,
          from_hour: janela.horaInicio,
          to_hour: janela.horaFim,
          timezone: janela.fuso,
          label: vinteQuatroPorSete ? "24x7" : "8x5",
        },
        control_plane: {
          availability_percent: r.planoDeControle.percentual,
          target_percent: r.planoDeControle.meta,
          within_target: r.planoDeControle.dentroDaMeta,
          error_budget_seconds_left: r.planoDeControle.orcamentoSegundos,
        },
        audit_trail: {
          availability_percent: r.trilha.percentual,
          target_percent: r.trilha.meta,
          within_target: r.trilha.dentroDaMeta,
          error_budget_seconds_left: r.trilha.orcamentoSegundos,
        },
        // Fora da janela NÃO conta para a meta, mas aparece: uma trilha que cai
        // toda madrugada e volta às 8h atinge 100% e está claramente quebrada.
        outside_window_seconds: r.trilha.segundosForaDaJanela,
        maintenance: {
          windows: r.manutencao.janelas,
          excluded_seconds: r.manutencao.segundosExcluidos,
          declared_by: r.manutencao.responsaveis,
          label: r.manutencao.label,
        },
        // Bloco separado, e fora do cálculo da meta acima.
        ...(conectores === null
          ? {}
          : {
              connectors: conectores.map((c) => ({
                connector_id: c.connectorId,
                kind: c.kind,
                state: c.estado,
                last_check_at: c.ultimaVerificacaoEm,
                duration_ms: c.duracaoMs,
                consecutive_failures: c.falhasConsecutivas,
                checks_in_period: c.verificacoesNoPeriodo,
                // `null` e não `0` quando não houve verificação: "não medimos" e
                // "medimos e deu zero" são fatos diferentes.
                available_percent: c.proporcaoDisponivel,
                // Rótulo textual junto do número (Princípio VII).
                label:
                  c.verificacoesNoPeriodo === 0
                    ? `${c.kind}: nenhuma verificação no período`
                    : `${c.kind}: ${c.proporcaoDisponivel}% de verificações boas em ` +
                      `${c.verificacoesNoPeriodo}, estado atual ${c.estado}`,
              })),
            }),
        ...(dispositivos === null
          ? {}
          : {
              devices: dispositivos.map((d) => ({
                device_id: d.deviceId,
                name: d.name,
                state: d.estado,
                last_validated_at: d.ultimaValidacaoEm,
                duration_ms: d.duracaoMs,
                consecutive_failures: d.falhasConsecutivas,
                attempts_in_period: d.tentativasNoPeriodo,
                success_percent: d.proporcaoSucesso,
                label:
                  d.tentativasNoPeriodo === 0
                    ? `${d.name}: nenhuma validação no período`
                    : `${d.name}: ${d.proporcaoSucesso}% de sucesso em ` +
                      `${d.tentativasNoPeriodo}, estado atual ${d.estado}`,
              })),
            }),
        ...(reconciliacao === null
          ? {}
          : {
              reconciliation: reconciliacao.map((r) => ({
                connector_id: r.connectorId,
                last_sync_at: r.ultimaSyncEm,
                last_sync_status: r.ultimaSyncStatus,
                duration_ms: r.duracaoMs,
                imported_count: r.importedCount,
                linked_count: r.linkedCount,
                open_candidates: r.candidatosAbertos,
                open_conflicts: r.conflitosAbertos,
                label:
                  r.ultimaSyncEm === null
                    ? "Nautobot: nenhuma sincronização registrada"
                    : `Nautobot: última sync ${r.ultimaSyncStatus} — ` +
                      `${r.importedCount} importados, ${r.linkedCount} vinculados, ` +
                      `${r.candidatosAbertos} candidatos, ${r.conflitosAbertos} conflitos`,
              })),
            }),
        label:
          `trilha em ${r.trilha.percentual}% e plano de controle em ` +
          `${r.planoDeControle.percentual}% na janela ${vinteQuatroPorSete ? "24x7" : "8x5"} ` +
          `(${janela.fuso}), nos últimos ${dias} dias`,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
