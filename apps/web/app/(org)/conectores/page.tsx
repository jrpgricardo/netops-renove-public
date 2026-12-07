/**
 * T328 · Tela de conectores (FR-044, Princípio VII).
 *
 * Registro, verificação sob demanda e histórico recente na mesma tela. O
 * histórico está aqui e não escondido atrás de um clique porque o estado atual
 * sozinho não distingue um conector estável de um que oscila — e o que oscila é
 * o que consome o operador.
 *
 * **Nenhuma cor carrega informação sozinha**: cada estado tem rótulo textual, e
 * cada falha traz a ação sugerida ao lado.
 */
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { ACAO_SUGERIDA, ROTULO_DE_ESTADO } from "@/lib/connectors/apresentacao.js";
import { historicoDeVerificacoes, listarConectores } from "@/lib/connectors/registry.js";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

const instante = (d: Date | null) =>
  d ? d.toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—";

export default async function ConectoresPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "connector.read").allowed) return { permitido: false as const };

    const conectores = await listarConectores(tx, true);
    const historicos = await Promise.all(
      conectores.map(async (c) => [c.id, await historicoDeVerificacoes(tx, c.id, 5)] as const),
    );
    return {
      permitido: true as const,
      // Ver o estado e DISPARAR a verificação são permissões distintas: disparar
      // consome a credencial e alcança a rede do cliente.
      podeVerificar: decide(perfil, "connector.check").allowed,
      podeRegistrar: decide(perfil, "connector.create").allowed,
      conectores,
      historicos: new Map(historicos),
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA CONECTORES]</p>
      </main>
    );
  }

  const { conectores, historicos, podeVerificar, podeRegistrar } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Conectores</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Nautobot e Oxidized do ambiente ativo. A verificação é{" "}
          <strong>somente leitura</strong>: não sincroniza inventário, não importa configuração e
          não dispara backup.
        </p>
      </header>

      {podeRegistrar ? (
        <p className="font-mono text-sm">[REGISTRO DISPONÍVEL] use POST /api/connectors</p>
      ) : (
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA REGISTRAR]</p>
      )}

      {conectores.length === 0 ? (
        <p className="font-mono text-sm">[NENHUM CONECTOR REGISTRADO NESTE AMBIENTE]</p>
      ) : (
        <ul className="space-y-6">
          {conectores.map((c) => (
            <li key={c.id} className="netops-card space-y-2">
              <h2 className="font-medium">
                {c.kind} — {c.baseUrl}{" "}
                {c.status === "arquivado" && (
                  <span className="font-mono text-sm">[ARQUIVADO]</span>
                )}
              </h2>
              <p className="font-mono text-sm">
                {ROTULO_DE_ESTADO[c.lastState ?? "desconhecido"] ?? "[DESCONHECIDO]"} — última
                verificação em {instante(c.lastCheckAt)}
              </p>
              <p className="text-sm">
                {ACAO_SUGERIDA[c.lastState ?? "desconhecido"] ??
                  "Dispare uma verificação para saber o estado."}
              </p>
              {c.consecutiveFailures > 0 && (
                <p className="font-mono text-sm">
                  [{c.consecutiveFailures} FALHA(S) CONSECUTIVA(S)]
                  {c.consecutiveFailures >= 3 && " — alerta aberto"}
                </p>
              )}
              <p className="font-mono text-sm">
                {podeVerificar
                  ? `[VERIFICAÇÃO DISPONÍVEL] use POST /api/connectors/${c.id}/check`
                  : "[SEM PERMISSÃO PARA VERIFICAR]"}
              </p>

              <table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
                <caption className="sr-only">
                  Últimas verificações de {c.kind} em {c.baseUrl}
                </caption>
                <thead>
                  <tr className="bg-[var(--netops-card)] text-left">
                    <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Quando</th>
                    <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
                    <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Duração</th>
                    <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Erro</th>
                  </tr>
                </thead>
                <tbody>
                  {(historicos.get(c.id) ?? []).length === 0 ? (
                    <tr>
                      <td className="border border-[var(--netops-border)] px-3 py-2 font-mono" colSpan={4}>
                        [SEM VERIFICAÇÕES REGISTRADAS]
                      </td>
                    </tr>
                  ) : (
                    (historicos.get(c.id) ?? []).map((v) => (
                      <tr key={v.id}>
                        <th
                          scope="row"
                          className="border border-[var(--netops-border)] px-3 py-2 text-left font-normal font-mono"
                        >
                          {instante(v.checkedAt)}
                        </th>
                        <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                          {ROTULO_DE_ESTADO[v.state] ?? "[DESCONHECIDO]"}
                        </td>
                        <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                          {v.durationMs} ms
                        </td>
                        {/* Já sanitizado no worker. Não existe caminho para o
                            texto bruto em lugar nenhum da plataforma. */}
                        <td className="border border-[var(--netops-border)] px-3 py-2">
                          {v.sanitizedError ?? "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
