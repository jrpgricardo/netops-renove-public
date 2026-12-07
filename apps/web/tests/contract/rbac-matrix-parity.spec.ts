import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS, MATRIX, NONEXISTENT_ACTIONS, ROLES, type Role } from "@netops/contracts";

/**
 * Paridade entre a matriz PUBLICADA e o motor de RBAC (FR-009, FR-010).
 *
 * `packages/contracts/index.ts` afirma que a matriz é a fonte única e que
 * "alterar permissão sem alterar rbac-matrix.md é o tipo de divergência que o
 * teste existe para pegar" — só que o teste não existia. A cópia publicada em
 * `packages/contracts/rbac-matrix.md` ficou sem a linha de `user.read` por um
 * incremento inteiro, presente no código, na cópia de `specs/` e no ADR-0009,
 * e nenhum gate reclamou. Este teste fecha as duas direções e mais a paridade
 * entre as duas cópias do documento, que precisam concordar célula a célula.
 */
const RAIZ = join(import.meta.dirname, "../../../..");

const COPIAS = {
  publicada: join(RAIZ, "packages/contracts/rbac-matrix.md"),
  especificada: join(RAIZ, "specs/001a1-fundacao-operacional-minima/contracts/rbac-matrix.md"),
} as const;

/** Coluna da tabela ↔ perfil, na ordem em que a matriz os apresenta. */
const COLUNAS: readonly Role[] = ROLES;

/**
 * Lê as células da tabela. Uma linha pode agrupar ações do mesmo prefixo
 * (`environment.create` / `update` / `archive`): o primeiro token fixa o
 * prefixo e os tokens seguintes sem ponto o herdam.
 */
function lerMatriz(caminho: string): Map<string, Set<Role>> {
  const celulas = new Map<string, Set<Role>>();
  for (const linha of readFileSync(caminho, "utf8").split("\n")) {
    if (!linha.startsWith("|")) continue;
    const partes = linha.split("|").slice(1, -1);
    if (partes.length < 6) continue;

    const tokens = [...partes[0]!.matchAll(/`([a-z_.]+)`/g)].map((m) => m[1]!);
    if (tokens.length === 0 || !tokens[0]!.includes(".")) continue;
    const prefixo = tokens[0]!.split(".")[0]!;

    const permitidos = new Set<Role>();
    partes.slice(1, 6).forEach((celula, i) => {
      const v = celula.trim();
      if (v === "✔" || v === "✔ (próprio)") permitidos.add(COLUNAS[i]!);
      else if (v !== "—") throw new Error(`célula ilegível em ${caminho}: ${JSON.stringify(v)}`);
    });

    for (const t of tokens) {
      const acao = t.includes(".") ? t : `${prefixo}.${t}`;
      celulas.set(acao, permitidos);
    }
  }
  return celulas;
}

/**
 * Ajuste de 2026-08-28, ao acrescentar as ações do 1A.2 (T115).
 *
 * O teste original exigia que CADA cópia declarasse exatamente as ações do
 * código. A premissa era de matriz única, e ela caiu quando um segundo
 * incremento passou a acrescentar ações: a matriz especificada do 1A.1 não pode
 * conhecer `alert.read`, que nasceu depois dela.
 *
 * O rigor não foi afrouxado, foi colocado no lugar certo:
 *   - a cópia PUBLICADA é o contrato vigente e continua exigindo EXATIDÃO —
 *     nenhuma ação do código fora dela, nenhuma linha dela fora do código;
 *   - a cópia ESPECIFICADA de um incremento é SUBCONJUNTO: tudo o que ela
 *     declara precisa existir no código e conferir célula a célula, mas ela não
 *     responde por ações de incrementos posteriores.
 *
 * O que continuaria pegando o defeito que originou este arquivo — a linha de
 * `user.read` ausente da cópia publicada por um incremento inteiro — é a
 * exatidão da publicada, que segue intacta.
 */
describe.each(Object.entries(COPIAS))("matriz %s ↔ motor de RBAC", (rotulo, caminho) => {
  const matrizDoc = lerMatriz(caminho);
  const exigeExatidao = rotulo === "publicada";

  it("declara exatamente as ações que o código conhece", () => {
    const esperadas = [...ACTIONS, ...NONEXISTENT_ACTIONS].sort();
    const documentadas = [...matrizDoc.keys()].sort();
    const sobrando = documentadas.filter((a) => !esperadas.includes(a as never));
    expect(sobrando, `na matriz e ausentes do código: ${sobrando.join(", ")}`).toEqual([]);

    if (exigeExatidao) {
      const faltando = esperadas.filter((a) => !matrizDoc.has(a));
      expect(faltando, `no código e ausentes da matriz publicada: ${faltando.join(", ")}`).toEqual([]);
    }
  });

  it.each(ACTIONS)("os perfis de %s conferem com o motor", (acao) => {
    // Ação que a cópia não declara é de outro incremento; a exatidão da
    // publicada, acima, é quem garante que nenhuma fique sem documento.
    if (!matrizDoc.has(acao)) {
      expect(exigeExatidao).toBe(false);
      return;
    }
    const doc = [...(matrizDoc.get(acao) ?? [])].sort();
    const codigo = [...MATRIX[acao]].sort();
    expect(doc).toEqual(codigo);
  });

  it.each(NONEXISTENT_ACTIONS)("%s aparece negada para todos os perfis", (acao) => {
    expect([...(matrizDoc.get(acao) ?? [])]).toEqual([]);
  });
});

it("as duas cópias da matriz concordam nas ações que ambas declaram", () => {
  // A publicada é superconjunto desde o 1A.2. Onde as duas falam da mesma ação,
  // precisam dizer a mesma coisa — divergência aí seria a matriz contradizendo
  // a si mesma, que é o defeito original que este arquivo existe para pegar.
  const publicada = lerMatriz(COPIAS.publicada);
  const especificada = lerMatriz(COPIAS.especificada);
  const comuns = [...especificada.keys()].filter((a) => publicada.has(a)).sort();
  const serializar = (m: Map<string, Set<Role>>) =>
    comuns.map((a) => `${a}: ${[...(m.get(a) ?? [])].sort().join(",")}`);
  expect(serializar(publicada)).toEqual(serializar(especificada));
  // E nenhuma ação da especificada pode ter sumido da publicada.
  const sumidas = [...especificada.keys()].filter((a) => !publicada.has(a));
  expect(sumidas, `na matriz do 1A.1 e ausentes da publicada: ${sumidas.join(", ")}`).toEqual([]);
});
