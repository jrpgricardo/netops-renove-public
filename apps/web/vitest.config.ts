import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// `pathname` codificaria os espaços do caminho como %20 e o alias não
// resolveria — o repositório mora em um diretório com espaço no nome.
const ROOT = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "");

// Piso de cobertura de plan.md, exigido pela Constitution v1.1.0 (SC-010).
// 70% global; 90% nos módulos de risco crítico. O incremento não converge abaixo.
export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  test: {
    environment: "node",
    // VM Linux de validação (T474): serializa forks para evitar OOM com
    // Testcontainers. Ative com NETOPS_VITEST_SERIAL=1 — não passe
    // --pool/--maxWorkers soltos na CLI: Vitest 2.x conflita minThreads/maxThreads.
    ...(process.env.NETOPS_VITEST_SERIAL === "1"
      ? {
          pool: "forks" as const,
          minWorkers: 1,
          maxWorkers: 1,
          fileParallelism: false,
        }
      : {}),
    // A jornada roda no Playwright, com servidor Next e navegador de verdade.
    // Sem esta exclusão o vitest tenta coletá-la e falha ao carregar o estado
    // que só o `prepare` da e2e produz.
    exclude: ["node_modules/**", "tests/e2e/**"],
    testTimeout: 60_000, // Testcontainers sobe PostgreSQL real
    // Sem hookTimeout global: unit/contrato não devem herdar margem de 180s.
    // Teardown lento de Testcontainers usa afterAll(..., 60_000) local
    // (RCA 2026-09-10 device-metrics-afterall).
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["lib/**", "app/api/**"],
      // `lib/db/client.ts` foi excluído daqui até 2026-08-28, sob o argumento de
      // que era "fiação de conexão, sem lógica a exercitar". Deixou de ser
      // verdade quando a inicialização virou preguiçosa: o arquivo passou a
      // conter o caminho que decide se a aplicação falha de forma observável sem
      // configuração, e é exatamente isso que precisa de teste. Exclusão
      // removida, e o módulo entra no piso dos de risco crítico.
      thresholds: {
        lines: 70,
        "lib/scope/**": { lines: 90 },
        "lib/rbac/**": { lines: 90 },
        "lib/audit/**": { lines: 90 },
        "lib/vault/**": { lines: 90 },
        "lib/db/client.ts": { lines: 90 },
        // Fronteira autenticada (T120): é aqui que se decide quem atravessa. Um
        // módulo mal coberto neste ponto é onde a fronteira falharia sem
        // ninguém ver.
        "lib/identity/**": { lines: 90 },
        // T108 · Os dois diretórios da US3. O limiar só entra agora porque eles
        // só nascem em T161 e T164: apontado para caminho inexistente, ou seria
        // ignorado em silêncio — piso que não é piso — ou reprovaria o gate com
        // 0% de um diretório vazio, deixando o CI cronicamente vermelho até a
        // US3. CI vermelho por semanas ensina a ignorar CI.
        //
        // `lib/retention` decide por quanto tempo a trilha sobrevive;
        // `lib/alerting` decide o que sai da plataforma pela rede. Os dois
        // merecem o mesmo piso dos módulos de fronteira.
        "lib/retention/**": { lines: 90 },
        "lib/alerting/**": { lines: 90 },
        // B-015: o agendador decide o que roda e o que não roda. Um caminho mal
        // coberto aqui é uma rotina que não executa — e a falha dele é
        // silenciosa por natureza: nada acontece, e nada avisa que nada
        // aconteceu.
        "lib/scheduler/**": { lines: 90 },
        // T330 · Incremento 1B. `lib/connectors` contém a EXCEÇÃO da ADR-0016 —
        // o único caminho de leitura de segredo da aplicação. Um ramo mal
        // coberto aqui é um guarda que ninguém exercitou, e os guardas são a
        // mitigação inteira da exceção: sem eles, o que resta é a boa intenção
        // de quem escreveu o código.
        "lib/connectors/**": { lines: 90 },
        "lib/devices/**": { lines: 90 },
        // Inc 3A · reconciliação Nautobot: orquestração, mapeamento e promoção.
        "lib/sync/**": { lines: 90 },
        "lib/destinations/**": { lines: 90 },
        "lib/redis/**": { lines: 90 },
        // Incremento 5 / Corte A: pipeline e máquina de estados governada.
        "lib/automacao/**": { lines: 90 },
        "lib/planos/**": { lines: 90 },
        // Inc 4 · Copiloto: é aqui que a redação de contexto (SR-002, SR-010) e
        // o fail-closed de auditoria pré-LLM (SR-011, ADR-0023 guarda 7) vivem.
        // Um ramo mal coberto em `redact-context.ts` é campo proibido que pode
        // escapar para o LLM sem que nenhum teste tenha percorrido esse caminho.
        "lib/copilot/**": { lines: 90 },
      },
    },
  },
  // O código de produção importa com extensão .js (ESM/NodeNext), mas o fonte
  // é .ts. Sem a primeira regra o alias resolveria para um arquivo inexistente
  // e as rotas ficariam sem teste — que é o pior desfecho possível aqui.
  resolve: {
    alias: [
      { find: /^@\/(.*)\.js$/, replacement: `${ROOT}/$1.ts` },
      { find: "@/", replacement: `${ROOT}/` },
    ],
  },
});
