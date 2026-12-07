/**
 * T064 · Tela de saúde dos componentes (FR-036, Princípio VI).
 *
 * Saúde de conector e frescor do dado são superfície de produto, não telemetria
 * de engenharia: o operador precisa saber quando o dado não é confiável, e essa
 * informação não pode morar só num painel que ele não abre durante o incidente.
 *
 * Por isso a tela mostra o horário da verificação e diz explicitamente quando o
 * resultado envelheceu. Um "[OK]" sem data é pior que nenhum: sugere um agora
 * que ninguém confirmou.
 */
import Link from "next/link";
import { withPageScope } from "@/lib/api/page-scope.js";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { decide } from "@/lib/rbac/engine.js";
import { readHealth, PROBE_INTERVAL_MS, type ComponentHealth } from "@/lib/health/probe.js";
import { listarConectores } from "@/lib/connectors/registry.js";
import { ACAO_SUGERIDA, ROTULO_DE_ESTADO } from "@/lib/connectors/apresentacao.js";
import { lerCoberturaLocal } from "@/lib/devices/cobertura-local.js";
import { listarDispositivos } from "@/lib/devices/registry.js";
import { acaoSugerida, rotuloEstado } from "@/lib/devices/states.js";

export const dynamic = "force-dynamic";

function Linha({ nome, c }: { nome: string; c: ComponentHealth }) {
  return (
    <tr>
      <th scope="row" className="border border-[var(--netops-border)] px-3 py-2 text-left font-normal">
        {nome}
      </th>
      <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">{c.label}</td>
      <td className="border border-[var(--netops-border)] px-3 py-2">{c.detail}</td>
      <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
        {c.latencyMs === null ? "—" : `${c.latencyMs} ms`}
      </td>
    </tr>
  );
}

export default async function SaudePage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    const veredito = decide(perfil, "health.read");
    // T327 · Os conectores do cliente entram na MESMA tela dos componentes da
    // plataforma, e em bloco separado. Juntos, porque durante um incidente
    // ninguém abre duas telas para descobrir de que lado está o problema.
    // Separados, porque a plataforma responder e o Nautobot do cliente não são
    // fatos diferentes, e misturá-los faria a saúde da instalação parecer
    // degradada por um servidor que não é dela.
    //
    // A leitura tem permissão PRÓPRIA: quem vê saúde não vê necessariamente os
    // endereços internos dos conectores do cliente.
    const podeVerConectores = decide(perfil, "connector.read").allowed;
    const conectores = podeVerConectores ? await listarConectores(tx) : [];
    const podeVerDispositivos = decide(perfil, "device.read").allowed;
    const dispositivos = podeVerDispositivos ? await listarDispositivos(tx, false) : [];
    const cobertura = podeVerDispositivos ? await lerCoberturaLocal(tx) : null;
    return {
      permitido: veredito.allowed,
      podeVerConectores,
      conectores,
      podeVerDispositivos,
      dispositivos,
      cobertura,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA SAÚDE]</p>
      </main>
    );
  }

  const h = readHealth();
  const intervalo = Math.round(PROBE_INTERVAL_MS / 1000);

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6 text-[var(--netops-text)]">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">Saúde dos componentes</h1>
        <p className="font-mono text-sm">
          [{h.overall.toUpperCase()}] estado agregado desta instância
        </p>
        <p className="text-sm text-[var(--netops-muted)]">
          {h.checkedAt
            ? `Verificado em ${h.checkedAt.toISOString().replace("T", " ").slice(0, 19)} UTC — sondagem a cada ${intervalo}s.`
            : "Ainda não verificado por esta instância desde a partida."}
        </p>
        <p className="text-sm text-[var(--netops-muted)]">
          Saúde do motor AWX Lab também aparece no badge de{" "}
          <Link href="/automacao" className="netops-link">
            Automação
          </Link>
          ; dado velho nunca é apresentado como saudável.
        </p>
      </header>

      {h.stale && (
        <p className="rounded-md border border-[var(--netops-border)] bg-[var(--netops-card)] px-3 py-2 font-mono text-sm text-[var(--netops-warn)]">
          [DADO DESATUALIZADO] A sondagem interna não concluiu dentro do prazo esperado. O que está
          abaixo pode não refletir o estado atual — trate como desconhecido, não como saudável.
        </p>
      )}

      <div className="netops-card overflow-x-auto"><table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
        <caption className="sr-only">
          Estado de cada componente, com detalhe e tempo de resposta da última verificação
        </caption>
        <thead>
          <tr className="bg-[var(--netops-card)] text-left">
            <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">
              Componente
            </th>
            <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">
              Estado
            </th>
            <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">
              Detalhe
            </th>
            <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">
              Tempo de resposta
            </th>
          </tr>
        </thead>
        <tbody>
          <Linha nome="Banco de dados" c={h.database} />
          <Linha nome="Trilha de auditoria" c={h.trilha} />
          <Linha nome="Cofre de segredos" c={h.vault} />
          <Linha nome="Worker" c={h.worker} />
          <Linha nome="Tempo (NTP)" c={h.tempo} />
        </tbody>
      </table></div>

      {r.data.cobertura && (
        <section className="netops-card space-y-2" aria-label="Cobertura operacional local">
          <h2 className="text-base font-medium">Cobertura operacional (local)</h2>
          <p className="text-sm text-[var(--netops-muted)]">
            Contagens do ambiente ativo. Não consulta Oxidized nem equipamento.
          </p>
          <ul className="font-mono text-sm text-[var(--netops-text)]">
            <li>Dispositivos: {r.data.cobertura.dispositivos}</li>
            <li>Sincronizados Nautobot: {r.data.cobertura.sincronizadosNautobot}</li>
            <li>Com credencial: {r.data.cobertura.comCredencial}</li>
            <li>Dados incompletos: {r.data.cobertura.dadosIncompletos}</li>
            <li>Com vínculo Oxidized: {r.data.cobertura.comVinculoOxidized}</li>
            <li>Com coleta NAPALM: {r.data.cobertura.comColetaNapalm}</li>
            <li>Com falha NAPALM mais recente (fatos): {r.data.cobertura.comFalhaNapalmRecente}</li>
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-base font-medium tracking-tight">Conectores do cliente</h2>
        {!r.data.podeVerConectores ? (
          <p className="font-mono text-sm">[SEM PERMISSÃO PARA CONECTORES]</p>
        ) : r.data.conectores.length === 0 ? (
          <p className="font-mono text-sm">[NENHUM CONECTOR REGISTRADO NESTE AMBIENTE]</p>
        ) : (
          <div className="netops-card overflow-x-auto"><table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
            <caption className="sr-only">
              Estado da última verificação de cada conector, com a ação sugerida
            </caption>
            <thead>
              <tr className="bg-[var(--netops-card)] text-left">
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Conector</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Última verificação</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Ação sugerida</th>
              </tr>
            </thead>
            <tbody>
              {r.data.conectores.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="border border-[var(--netops-border)] px-3 py-2 text-left font-normal">
                    {c.kind} — {c.baseUrl}
                  </th>
                  {/* Princípio VII: o rótulo textual carrega o estado sozinho.
                      Cor nunca é o único meio — e neste painel ela nem existe. */}
                  <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                    {ROTULO_DE_ESTADO[c.lastState ?? "desconhecido"] ?? "[DESCONHECIDO]"}
                  </td>
                  <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                    {c.lastCheckAt
                      ? c.lastCheckAt.toISOString().replace("T", " ").slice(0, 19) + " UTC"
                      : "nunca verificado"}
                  </td>
                  <td className="border border-[var(--netops-border)] px-3 py-2">
                    {ACAO_SUGERIDA[c.lastState ?? "desconhecido"] ??
                      "Dispare uma verificação para saber o estado."}
                    {c.consecutiveFailures >= 3 &&
                      ` (${c.consecutiveFailures} falhas consecutivas — alerta aberto)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="text-xs text-[var(--netops-muted)]">
          Um conector fora do ar <strong>não</strong> significa plataforma fora do ar: o conector é
          do cliente, e a tabela acima é sobre a instalação. O erro exibido já chega sanitizado do
          worker — corpo bruto, cabeçalho de autenticação e caminho interno não existem em lugar
          nenhum da plataforma (SR-016).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-medium tracking-tight">Dispositivos cadastrados</h2>
        {!r.data.podeVerDispositivos ? (
          <p className="font-mono text-sm">[SEM PERMISSÃO PARA DISPOSITIVOS]</p>
        ) : r.data.dispositivos.length === 0 ? (
          <p className="font-mono text-sm">[NENHUM DISPOSITIVO NESTE AMBIENTE]</p>
        ) : (
          <div className="netops-card overflow-x-auto"><table className="w-full border-collapse border border-[var(--netops-border)] text-sm">
            <caption className="sr-only">
              Estado de validação de cada dispositivo, com última validação e ação sugerida
            </caption>
            <thead>
              <tr className="bg-[var(--netops-card)] text-left">
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Dispositivo</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Estado</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Última validação</th>
                <th scope="col" className="border border-[var(--netops-border)] px-3 py-2">Ação sugerida</th>
              </tr>
            </thead>
            <tbody>
              {r.data.dispositivos.map((d) => (
                <tr key={d.id}>
                  <th scope="row" className="border border-[var(--netops-border)] px-3 py-2 text-left font-normal">
                    {d.name} — {d.managementAddress}:{d.managementPort}
                  </th>
                  <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                    {rotuloEstado(d.validationState)}
                  </td>
                  <td className="border border-[var(--netops-border)] px-3 py-2 font-mono">
                    {d.lastValidatedAt
                      ? d.lastValidatedAt.toISOString().replace("T", " ").slice(0, 19) + " UTC"
                      : "nunca validado"}
                  </td>
                  <td className="border border-[var(--netops-border)] px-3 py-2">
                    {acaoSugerida(d.validationState)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="text-xs text-[var(--netops-muted)]">
          Dispositivo fora da allowlist ou sem credencial vinculada aparece como não validado — a
          validação real de conectividade chega na próxima entrega e não é disparada por esta tela.
        </p>
      </section>

      <p className="text-xs text-[var(--netops-muted)]">
        A verificação do banco confirma a capacidade de <strong>gravar</strong> a trilha, não apenas
        de conectar: a gravação é feita em transação que sempre reverte. Uma conexão saudável com
        disco cheio, privilégio revogado ou réplica somente-leitura responderia a uma checagem rasa e
        ainda assim impediria toda operação crítica (ADR-0008).
      </p>

      <p className="text-xs text-[var(--netops-muted)]">
        <strong>Tempo (NTP)</strong> é estado próprio, e não uma variedade de falha de certificado.
        Com mTLS, um relógio adiantado produz “certificado ainda não válido”: apresentar as duas
        causas juntas mandaria alguém renovar um certificado válido enquanto o problema é
        sincronização de tempo (ADR-0012).
      </p>
    </main>
  );
}
