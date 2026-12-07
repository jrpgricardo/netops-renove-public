import { readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";

const ARQUIVO_ESTADO = join(import.meta.dirname, ".e2e-state.json");

/**
 * Derruba os contêineres da jornada.
 *
 * Eles foram criados por `prepare.ts`, num processo que já terminou — as alças
 * não existem mais aqui, só os identificadores gravados no estado. Por isso a
 * parada usa o cliente Docker que o Testcontainers já traz, em vez de uma
 * dependência nova.
 *
 * A limpeza é explícita porque Ryuk pode estar desabilitado (é o caso em
 * ambiente com Docker remoto): deixar contêiner órfão custa memória de quem
 * roda a suíte várias vezes ao dia.
 */
export default async function globalTeardown(): Promise<void> {
  if (!existsSync(ARQUIVO_ESTADO)) return;

  try {
    const estado = JSON.parse(readFileSync(ARQUIVO_ESTADO, "utf8")) as {
      containers?: { postgres?: string; vault?: string };
    };
    const ids = Object.values(estado.containers ?? {}).filter(
      (id): id is string => typeof id === "string",
    );
    if (ids.length === 0) return;

    // `getContainerRuntimeClient` é o caminho público do Testcontainers para
    // falar com o Docker sem reimplementar descoberta de socket, contexto e
    // variáveis de ambiente.
    const { getContainerRuntimeClient } = await import("testcontainers");
    const client = await getContainerRuntimeClient();
    for (const id of ids) {
      try {
        await client.container.stop(client.container.getById(id));
      } catch {
        // já parado ou removido — falhar aqui esconderia o resultado do teste
        // que acabou de rodar, que é a informação que importa
      }
    }
  } finally {
    rmSync(ARQUIVO_ESTADO, { force: true });
  }
}
