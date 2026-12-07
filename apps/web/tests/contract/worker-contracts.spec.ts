import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * T129 · Os contratos de fronteira não declaram campo de segredo (SR-007, SR-008).
 *
 * A garantia é sobre a SUPERFÍCIE, não sobre a implementação: se o contrato
 * publica um campo chamado `password`, alguém vai preenchê-lo — e a revisão que
 * pegaria isso é justamente esta. Um valor de segredo que atravesse a fronteira
 * viola SR-008 em qualquer direção, indo ou voltando.
 *
 * `probe-v1` fica FORA do gate por ser legado depreciado (ADR-0010): nenhuma
 * implementação do 1A.2 o usa, e testá-lo daria a impressão de que ele ainda
 * vale. Ele permanece no repositório como registro do que a plataforma prometeu
 * antes, e sua remoção é decisão futura de depreciação.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const DIR = join(RAIZ, "specs/001a2-endurecimento-fronteira/contracts");

const CONTRATOS = {
  "probe-v2 (2.0.0)": join(DIR, "probe-v2.yaml"),
  "audit-ingest-v1 (1.2.0)": join(DIR, "audit-ingest-v1.yaml"),
} as const;

/**
 * Nomes que denunciam VALOR de segredo. `*_ref`, `*_path` e `fingerprint` são
 * deliberadamente aceitos: referência, caminho e impressão são o oposto do
 * valor — é assim que o produto move segredo sem movê-lo.
 */
const PROIBIDOS = [
  "password", "passwd", "senha", "secret_value", "credential_value",
  "private_key", "privatekey", "api_key", "apikey", "token_value",
  "community_string", "passphrase", "plaintext",
];

/** Campos permitidos que CONTÊM um proibido como substring. */
const PERMITIDOS = ["secret_ref", "vault_path", "credential_ref", "credential_id", "fingerprint_sha256"];

const lerCampos = (caminho: string): string[] => {
  const texto = readFileSync(caminho, "utf8");
  const campos: string[] = [];
  for (const linha of texto.split("\n")) {
    // Só nomes de propriedade em YAML: `  nome:` — descrição e comentário ficam
    // de fora, senão explicar que um segredo NÃO trafega seria proibido.
    const m = /^\s{2,}([a-z][a-z0-9_]*):/i.exec(linha);
    if (m && !linha.trim().startsWith("#")) campos.push(m[1]!);
  }
  return campos;
};

describe.each(Object.entries(CONTRATOS))("contrato %s", (rotulo, caminho) => {
  const campos = lerCampos(caminho);
  const texto = readFileSync(caminho, "utf8");

  it("o parser encontrou campos — se falhar aqui, o resto passa por vacuidade", () => {
    expect(campos.length, `${rotulo} sem campos lidos`).toBeGreaterThan(10);
  });

  it("não declara campo de valor de segredo, em nenhuma direção", () => {
    const suspeitos = campos.filter(
      (c) => PROIBIDOS.some((p) => c.toLowerCase().includes(p)) && !PERMITIDOS.includes(c),
    );
    expect(suspeitos, `campos suspeitos em ${rotulo}: ${suspeitos.join(", ")}`).toEqual([]);
  });

  it("declara a invariante geral: nenhum campo transporta valor de segredo", () => {
    // A ausência precisa ser LEGÍVEL. Sem a frase, a próxima revisão lê a falta
    // de um campo de senha como esquecimento e alguém o acrescenta de boa fé,
    // para "facilitar o diagnóstico".
    //
    // Os dois contratos declaravam isso de formas diferentes até 2026-08-29,
    // quando o audit-ingest-v1 foi alinhado ao probe-v2. Este teste é o que
    // impede a assimetria de voltar.
    // Espaços normalizados e sem distinguir caixa: o que se exige é a
    // GARANTIA declarada, não uma redação idêntica. Um contrato que a escreva
    // em maiúsculas, ou quebrada em duas linhas pelo YAML, continua a declarando.
    const normalizado = texto.replace(/\s+/g, " ").toLowerCase();
    expect(normalizado).toContain("nenhum campo transporta valor de segredo");
    expect(normalizado).toContain("em nenhuma direção");
  });

  it("veda campos extras onde há CORPO de entrada", () => {
    // A vedação protege a ENTRADA: sem ela, um campo de segredo passa sem estar
    // declarado — o contrato recusaria o que conhece e aceitaria o que não
    // conhece. Onde não há corpo (o worker só expõe GET desde probe-v2), não há
    // o que vedar.
    if (texto.includes("requestBody")) {
      expect(texto).toContain("additionalProperties: false");
    }
  });
});

describe("superfícies do 1A.2", () => {
  it("a matriz de permissão não declara ação de leitura de valor", () => {
    const matriz = readFileSync(join(DIR, "rbac-matrix-1a2.md"), "utf8");
    // Só as LINHAS DE TABELA: a matriz MENCIONA `credential.reveal` em prosa,
    // para dizer que ela permanece sem rota, verbo ou célula. Um teste que não
    // distingue declarar de mencionar proíbe documentar a ausência — e a
    // documentação é o que impede alguém de reintroduzir a ação de boa fé.
    const celulas = matriz
      .split("\n")
      .filter((l) => l.startsWith("|"))
      .join("\n");
    for (const proibida of ["credential.reveal", "secret.read", "credential.read_value"]) {
      expect(celulas, `a matriz não pode declarar ${proibida}`).not.toContain(proibida);
    }
  });

  it("o contrato de produto não devolve segredo em nenhuma rota", () => {
    const produto = readFileSync(join(DIR, "product-api-v1-1a2.yaml"), "utf8");
    const campos = lerCampos(join(DIR, "product-api-v1-1a2.yaml"));
    const suspeitos = campos.filter(
      (c) => PROIBIDOS.some((p) => c.toLowerCase().includes(p)) && !PERMITIDOS.includes(c),
    );
    expect(suspeitos).toEqual([]);
    // O webhook é a primeira saída de rede iniciada pela plataforma: o contrato
    // precisa dizer que ele carrega referência, nunca o valor de assinatura.
    expect(produto).toMatch(/secret|assinatura/i);
  });

  /**
   * T186 · O desfecho 409 precisa estar nos DOIS lugares — contrato e código.
   *
   * Um contrato que declara `conflito_integridade` sem implementação deixa o
   * worker esperando um sinal que nunca chega, e uma implementação sem contrato
   * faz o worker tratar como erro genérico o único desfecho que ele não deve
   * repetir em laço.
   */
  it("audit-ingest declara 202, 409 e conflito_integridade", () => {
    const contrato = readFileSync(join(DIR, "audit-ingest-v1.yaml"), "utf8");
    expect(contrato).toMatch(/"202"/);
    expect(contrato).toMatch(/"409"/);
    expect(contrato).toContain("conflito_integridade");
  });

  it("a rota de ingestão implementa os desfechos que o contrato declara", () => {
    const rota = readFileSync(
      join(DIR, "../../../apps/web/app/api/internal/audit-ingest/route.ts"),
      "utf8",
    );
    for (const desfecho of [
      "canal_nao_autenticado",
      "evento_malformado",
      "conflito_integridade",
    ]) {
      expect(rota, `a rota precisa produzir ${desfecho}`).toContain(desfecho);
    }
    expect(rota).toMatch(/status: 409/);
    expect(rota).toMatch(/status: 202/);
  });

  it("a rota extrai identidade do SOCKET e nunca de cabeçalho", () => {
    const rota = readFileSync(
      join(DIR, "../../../apps/web/app/api/internal/audit-ingest/route.ts"),
      "utf8",
    );
    // Sem comentários: a rota EXPLICA por que não lê cabeçalho, e o teste não
    // pode reprovar a explicação junto com a prática que ela proíbe.
    const codigo = rota
      .split("\n")
      .filter((l) => !l.trim().startsWith("*") && !l.trim().startsWith("//") && !l.trim().startsWith("/*"))
      .join("\n");
    expect(codigo).toContain("identidadeDoSocket");
    for (const forjavel of ["headers.get(\"x-client", "x-client-dn", "x-forwarded-client"]) {
      expect(codigo, `identidade não pode vir de ${forjavel}`).not.toContain(forjavel);
    }
  });

  it("os vetores de paridade do worker são idênticos ao contrato", () => {
    // A imagem do worker copia apenas `apps/worker`, então os vetores precisam
    // de uma cópia que viaje com ela. A duplicação é aceitável; a DIVERGÊNCIA
    // não é — dois arquivos diferentes fariam o gate Python validar contra um
    // alvo que já não é o da aplicação, e a paridade viraria teatro.
    const contrato = readFileSync(join(DIR, "canonical-vectors.json"), "utf8");
    const copia = readFileSync(
      join(DIR, "../../../apps/worker/tests/vectors/canonical-vectors.json"),
      "utf8",
    );
    expect(copia).toBe(contrato);
  });

  it("probe-v1 está fora do gate, e o motivo está escrito", () => {
    // Não é esquecimento: é decisão registrada. O arquivo continua existindo.
    const v1 = readFileSync(join(DIR, "probe-v1.yaml"), "utf8");
    expect(v1.length).toBeGreaterThan(0);
    const v2 = readFileSync(join(DIR, "probe-v2.yaml"), "utf8");
    expect(v2).toMatch(/probe-v1\.yaml.*(?:LEGADO|legado)/s);
  });
});
