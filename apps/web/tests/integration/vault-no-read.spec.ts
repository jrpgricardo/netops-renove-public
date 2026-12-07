import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startVault, type VaultHarness } from "../support/vault.js";
import { OpenBaoVault, VaultError, credentialPath } from "../../lib/vault/client.js";
import { segredoSintetico } from "../support/secrets.js";

/**
 * T052 · Ausência de leitura de valor (SR-008, SC-009).
 *
 * Este é o teste que transforma "a aplicação não lê segredo" de promessa em
 * fato verificável. Ele não pergunta ao nosso código se ele leu — pergunta ao
 * COFRE, pela trilha de auditoria dele, que a aplicação não controla e nem
 * poderia apagar (a política nega `sys/audit/*`).
 *
 * O ciclo completo roda contra OpenBao real, sob o token da política do
 * repositório: escreve, rotaciona, conta versões, destrói. Ao final, a trilha
 * do cofre não pode conter nenhuma leitura de `secret/data/*`.
 */
type Entrada = {
  type?: string;
  error?: string;
  auth?: { policies?: string[] };
  request?: { operation?: string; path?: string };
};

describe("ausência de leitura de valor no cofre", () => {
  let v: VaultHarness;
  let vault: OpenBaoVault;
  const path = credentialPath(
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "borda-sul",
  );

  beforeAll(async () => {
    v = await startVault();
    vault = new OpenBaoVault(v.addr, v.appToken);
  }, 240_000);

  afterAll(async () => {
    await v?.stop();
  });

  it("o ciclo de vida completo funciona sob a política da aplicação", async () => {
    const criada = await vault.write(path, "ssh_password", segredoSintetico());
    expect(criada.version).toBe(1);

    const rodada = await vault.rotate(path, "ssh_password", segredoSintetico());
    expect(rodada.version).toBe(2);
    // FR-025: a referência não muda, só o número.
    expect(rodada.path).toBe(criada.path);

    const destruidas = await vault.destroyAll(path);
    expect(destruidas).toBe(2);
  });

  it("a política NÃO concede leitura de valor — a tentativa é recusada pelo cofre", async () => {
    await vault.write(path, "api_token", segredoSintetico());

    // Chamada crua, fora do cliente: o cliente não tem função de leitura, e
    // este teste precisa provar que a barreira é do COFRE, não da ausência de
    // um método no nosso código.
    const res = await fetch(`${v.addr}/v1/secret/data/${path}`, {
      headers: { "X-Vault-Token": v.appToken },
    });
    expect([403, 404]).toContain(res.status);

    await vault.destroyAll(path);
  });

  it("o token root LÊ o valor — prova de que a recusa acima é da política", async () => {
    // Sem este caso, um 403 poderia significar "caminho errado" em vez de
    // "sem permissão". Com o root, o mesmo caminho devolve o dado.
    await vault.write(path, "api_token", segredoSintetico());
    const res = await fetch(`${v.addr}/v1/secret/data/${path}`, {
      headers: { "X-Vault-Token": v.rootToken },
    });
    expect(res.status).toBe(200);
    await vault.destroyAll(path);
  });

  it("SC-009: zero leituras de valor na trilha do cofre, para o token da aplicação", async () => {
    const entradas = (await v.auditLog()) as Entrada[];
    expect(entradas.length).toBeGreaterThan(0);

    // Leitura EFETIVA é a resposta sem erro: o cofre devolveu o valor. Uma
    // tentativa recusada aparece na trilha com `error` preenchido e nada
    // trafegou — é a política agindo, não um vazamento. Contar as duas juntas
    // faria o teste falhar justamente quando a defesa funciona.
    const leiturasDeValor = entradas.filter(
      (e) =>
        e.type === "response" &&
        e.request?.operation === "read" &&
        (e.request.path ?? "").startsWith("secret/data/") &&
        !e.error &&
        // A leitura com o token root é a prova do caso anterior, não uma
        // leitura originada pela plataforma. SC-009 fala de leituras
        // ORIGINADAS PELA PLATAFORMA — o token da política netops-app.
        (e.auth?.policies ?? []).includes("netops-app"),
    );

    expect(
      leiturasDeValor.map((e) => e.request?.path),
      "a plataforma leu valor de segredo — SR-008 violado",
    ).toEqual([]);
  });

  it("toda tentativa de ler valor sob a política da aplicação foi NEGADA", async () => {
    // O complemento do caso acima: não basta não haver leitura bem-sucedida;
    // as tentativas que existiram precisam ter sido recusadas pelo cofre. Se
    // um dia o filtro anterior passar por não haver tentativa nenhuma, este
    // caso mostra que a barreira continua sendo exercida.
    const entradas = (await v.auditLog()) as Entrada[];
    const tentativas = entradas.filter(
      (e) =>
        e.type === "response" &&
        e.request?.operation === "read" &&
        (e.request.path ?? "").startsWith("secret/data/") &&
        (e.auth?.policies ?? []).includes("netops-app"),
    );
    expect(tentativas.length).toBeGreaterThan(0);
    for (const t of tentativas) {
      expect(t.error, `leitura não negada em ${t.request?.path}`).toMatch(/permission denied/);
    }
  });

  it("a trilha registra operações sobre metadata, e isso é o esperado", async () => {
    // Contar versões para destruir exige metadado. O teste fixa a distinção:
    // metadata pode, data não pode. Se um dia alguém trocar uma pela outra, a
    // asserção anterior falha e esta explica por quê.
    const entradas = (await v.auditLog()) as Entrada[];
    const metadados = entradas.filter(
      (e) =>
        typeof e.request?.path === "string" &&
        e.request.path.startsWith("secret/metadata/") &&
        (e.auth?.policies ?? []).includes("netops-app"),
    );
    expect(metadados.length).toBeGreaterThan(0);
  });

  it("o cliente do cofre não expõe nenhuma função de leitura de valor (SR-008)", () => {
    const superficie = Object.getOwnPropertyNames(OpenBaoVault.prototype);
    const suspeitas = superficie.filter((m) => /read|get|fetch|reveal|value/i.test(m));
    expect(suspeitas, `métodos suspeitos: ${suspeitas.join(", ")}`).toEqual([]);
    // Lista FECHADA: método novo no cliente precisa ser declarado aqui, e a
    // revisão pergunta o que ele faz. `checkReference` entrou em 2026-08-29
    // com o preflight (T140) — ele consulta `metadata`, nunca `data`, e devolve
    // apenas o desfecho: existe, não existe, negado, ou cofre fora. Nenhum
    // valor atravessa, e a trilha do próprio cofre comprova (SC-009).
    expect(superficie.sort()).toEqual(
      [
        "constructor", "call", "classify", "put", "write", "rotate",
        "destroyAll", "checkReference", "health",
      ].sort(),
    );
  });

  it("destruir caminho inexistente é recusado, não silencioso", async () => {
    const falha = await vault.destroyAll("org/x/env/y/credential/nunca-existiu").then(
      () => null,
      (e: unknown) => e,
    );
    expect(falha).toBeInstanceOf(VaultError);
    expect((falha as VaultError).kind).toBe("nao_encontrado");
  });
});
