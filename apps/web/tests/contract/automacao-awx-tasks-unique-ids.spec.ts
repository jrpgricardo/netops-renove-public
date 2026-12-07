import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Incremento 6 · Unicidade absoluta de IDs em `tasks.md` (0044).
 *
 * Conta **todas** as ocorrências de `T\d+` no arquivo inteiro (não só linhas de
 * checkbox). Cada ID deve aparecer exatamente uma vez; essa ocorrência deve ser
 * o identificador primário de uma linha `- [ ]` / `- [x]`.
 */
const TASKS = join(
  import.meta.dirname,
  "../../../../specs/0044-automacao-governada-awx-real/tasks.md",
);

const ID_RE = /T\d+/g;
const CHECKBOX_PRIMARY = /^[\t ]*- \[[ Xx]\] (T\d+)\b/;

describe("unicidade absoluta de IDs em tasks.md (0044)", () => {
  const texto = readFileSync(TASKS, "utf8");
  const linhas = texto.split(/\r?\n/);

  const todas = [...texto.matchAll(ID_RE)].map((m) => m[0]);

  const contagem = new Map<string, number>();
  for (const id of todas) {
    contagem.set(id, (contagem.get(id) ?? 0) + 1);
  }

  const linhasPorId = new Map<string, number[]>();
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (linha === undefined) continue;
    for (const m of linha.matchAll(ID_RE)) {
      const id = m[0];
      const lista = linhasPorId.get(id) ?? [];
      lista.push(i + 1);
      linhasPorId.set(id, lista);
    }
  }

  it("o arquivo é lido por completo", () => {
    expect(texto.length).toBeGreaterThan(500);
    expect(todas.length).toBeGreaterThan(10);
  });

  it("cada T\\d+ ocorre exatamente 1 vez no arquivo inteiro", () => {
    const ruins = [...contagem.entries()]
      .filter(([, n]) => n !== 1)
      .map(([id, n]) => `${id}=${n} (L${(linhasPorId.get(id) ?? []).join(",")})`);
    expect(
      {
        totalOcorrencias: todas.length,
        idsUnicos: contagem.size,
        duplicadosOuAusentes: ruins,
      }.duplicadosOuAusentes,
    ).toEqual([]);
  });

  it("cada ocorrência é o primário de uma única linha de checkbox", () => {
    const primarios = new Map<string, number>();
    const violacoes: string[] = [];
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      if (linha === undefined) continue;
      const idsNaLinha = [...linha.matchAll(ID_RE)].map((m) => m[0]);
      const m = CHECKBOX_PRIMARY.exec(linha);
      if (m) {
        const primario = m[1];
        if (primario === undefined) continue;
        if (idsNaLinha.length !== 1 || idsNaLinha[0] !== primario) {
          violacoes.push(`L${i + 1}: checkbox com ids extras → ${linha}`);
        }
        if (primarios.has(primario)) {
          violacoes.push(`L${i + 1}: primário repetido ${primario} (já em L${primarios.get(primario)})`);
        }
        primarios.set(primario, i + 1);
      } else if (idsNaLinha.length > 0) {
        violacoes.push(
          `L${i + 1}: ID fora de checkbox → ${idsNaLinha.join(", ")} | ${linha}`,
        );
      }
    }
    expect(violacoes, violacoes.join("\n")).toEqual([]);
    expect([...primarios.keys()].sort()).toEqual([...contagem.keys()].sort());
  });
});
