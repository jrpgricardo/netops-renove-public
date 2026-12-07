import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startWorkerHarness, type WorkerHarness } from "../support/worker.js";

/**
 * T106 · Fumaça do harness do worker (FR-032).
 *
 * Não testa a fronteira — testa o HARNESS. A fronteira é T131/T136, e este
 * arquivo existe para que, quando ela chegar, o instrumento já esteja provado.
 * A lição veio de perto: em 2026-08-28 os testes de isolamento falharam três
 * vezes por defeito do próprio instrumento, não do sistema.
 */
describe("harness do worker", () => {
  let w: WorkerHarness;

  beforeAll(async () => {
    w = await startWorkerHarness();
  }, 300_000);
  afterAll(async () => {
    await w?.stop();
  });

  it("sobe o worker a partir do Dockerfile da instalação", () => {
    expect(w.host).toBeTruthy();
    expect(w.port).toBeGreaterThan(0);
  });

  it("roda como não-root, com o mesmo uid da instalação", async () => {
    const { output } = await w.container.exec(["id", "-u"]);
    expect(output.trim()).toBe("10001");
  });

  it("entrega PKI efêmera utilizável pelo cliente do teste", () => {
    expect(w.pki.ca).toContain("BEGIN CERTIFICATE");
    expect(w.pki.clientCert).toContain("BEGIN CERTIFICATE");
    expect(w.pki.clientKey).toContain("PRIVATE KEY");
  });

  it("monta o material do worker dentro do contêiner", async () => {
    const { output } = await w.container.exec(["ls", "/etc/netops/pki"]);
    expect(output).toContain("ca.crt");
    expect(output).toContain("worker.crt");
    expect(output).toContain("worker.key");
  });

  it("não recebe variável de banco nem de cofre", async () => {
    // A mesma ausência que a instalação garante. Um harness mais permissivo que
    // a produção provaria uma configuração que ninguém vai rodar.
    const { output } = await w.container.exec(["env"]);
    expect(output).not.toMatch(/DATABASE_URL|POSTGRES|BAO_|VAULT/i);
  });
});
