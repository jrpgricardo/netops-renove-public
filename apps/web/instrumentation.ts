/**
 * T211 · Partida das rotinas de fundo (B-015, ADR-0015).
 *
 * `instrumentation.ts` é o gancho de inicialização do Next: roda uma vez por
 * processo, antes de servir a primeira requisição. É o lugar certo para o que
 * precisa existir independentemente de alguém chamar uma rota.
 *
 * **Duas rotinas nasciam mortas até aqui**, e a segunda é constrangedora:
 *
 *   - o AGENDADOR (B-015), que ninguém chamava — a lacuna que este bloco fecha;
 *   - a SONDAGEM DE SAÚDE (`startHealthProbe`, do 1A.1), que também nunca era
 *     iniciada em produção. `readHealth()` devolvia o estado inicial, que
 *     envelhece na hora, e a tela de saúde relatava `desconhecido` para sempre.
 *     A função existia, tinha teste e não tinha chamador.
 *
 * `runtime === "nodejs"` porque as duas dependem de `setInterval`, de conexão
 * com o banco e de `process` — nada disso existe no runtime de borda, e o Next
 * carrega este arquivo nos dois.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Desligável por ambiente: no build e nos testes de jornada não há razão para
  // uma instância acordar a cada 30 s, e uma variável explícita é mais honesta
  // que adivinhar pelo `NODE_ENV`.
  if (process.env.NETOPS_BACKGROUND_JOBS === "off") return;

  const { startHealthProbe } = await import("./lib/health/probe.js");
  const { iniciarAgendador } = await import("./lib/scheduler/runner.js");

  startHealthProbe();
  iniciarAgendador();
}
