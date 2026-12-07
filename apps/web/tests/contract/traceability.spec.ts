import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "../../../..");

/**
 * T059 + T181 · Rastreabilidade requisito ↔ tarefa, nos DOIS sentidos (SC-010).
 *
 * Um requisito sem tarefa não é implementado; uma tarefa sem requisito é
 * trabalho que ninguém pediu. As duas direções falham o build.
 *
 * **T181 · Estendido para as DUAS specs.** A premissa original era de spec
 * única, e ela caiu quando o 1A.2 passou a citar requisitos que a spec do 1A.1
 * não conhece — e a acrescentar tarefas de infraestrutura de qualidade, cuja
 * origem é a Constitution e não um requisito numerado. Duas mudanças de forma:
 *
 *   1. os requisitos são a UNIÃO das duas specs, porque uma tarefa do 1A.2 pode
 *      legitimamente citar FR do 1A.1 — ela estende o que já existe;
 *   2. `(Constitution: ...)` é origem válida. Piso de cobertura e gate de lint
 *      não descendem de requisito de produto; exigir um número faria alguém
 *      inventá-lo, e um número inventado é pior que nenhum.
 */
const INCREMENTOS = {
  "1A.1": "specs/001a1-fundacao-operacional-minima",
  "1A.2": "specs/001a2-endurecimento-fronteira",
  "3A": "specs/003-reconciliacao-nautobot",
  "4": "specs/004-copiloto-consulta-diagnostico",
  "4.1": "specs/0041-hardening-producao-acesso",
  "5": "specs/0042-automacao-governada-corte-a",
} as const;

const ler = (dir: string, arquivo: string) => readFileSync(join(RAIZ, dir, arquivo), "utf8");

/** Requisitos declarados nas specs rastreadas (prosa `**FR-000**:` ou tabela `| FR-000 |`). */
const requisitos = new Set(
  Object.values(INCREMENTOS).flatMap((dir) => {
    const texto = ler(dir, "spec.md");
    const prosa = [...texto.matchAll(/\*\*((?:FR|SR|SC)-\d{3})\*\*: /g)].map((m) => m[1]!);
    const tabela = [...texto.matchAll(/\| ((?:FR|SR|SC)-\d{3}) \|/g)].map((m) => m[1]!);
    return [...prosa, ...tabela];
  }),
);

type Tarefa = { id: string; corpo: string; incremento: string };

const tarefas: Tarefa[] = Object.entries(INCREMENTOS).flatMap(([incremento, dir]) =>
  [...ler(dir, "tasks.md").matchAll(/^- \[[ Xx]\] (T\d{3})(.*)$/gm)].map((m) => ({
    id: m[1]!,
    corpo: m[2]!,
    incremento,
  })),
);

const citados = new Set(
  tarefas.flatMap((t) => [...t.corpo.matchAll(/(?:FR|SR|SC)-\d{3}/g)].map((m) => m[0])),
);

/** FR-040 é ponto de extensão: contrato, não código. Ausência deliberada. */
const SEM_TAREFA_POR_DECISAO = new Set(["FR-040"]);

/** Origem alternativa aceita: infraestrutura de qualidade não vem de FR. */
const ORIGEM_CONSTITUTION = /\(Constitution:/;

describe("rastreabilidade entre spec e tasks", () => {
  it("todo requisito das duas specs tem ao menos uma tarefa", () => {
    const orfaos = [...requisitos].filter((r) => !citados.has(r) && !SEM_TAREFA_POR_DECISAO.has(r));
    expect(orfaos, `requisitos sem tarefa: ${orfaos.join(", ")}`).toEqual([]);
  });

  it("toda tarefa cita um requisito OU declara origem na Constitution", () => {
    const mudas = tarefas
      .filter((t) => !/\((?:FR|SR|SC)-\d{3}/.test(t.corpo) && !ORIGEM_CONSTITUTION.test(t.corpo))
      .map((t) => `${t.incremento}:${t.id}`);
    expect(mudas, `tarefas sem origem declarada: ${mudas.join(", ")}`).toEqual([]);
  });

  it("nenhuma tarefa cita requisito que não existe em spec nenhuma", () => {
    const inventados = [...citados].filter((c) => !requisitos.has(c));
    expect(inventados, `citados e inexistentes: ${inventados.join(", ")}`).toEqual([]);
  });

  it("os identificadores do 1A.1 são contínuos e sem duplicata", () => {
    const nums = tarefas.filter((t) => t.incremento === "1A.1").map((t) => Number(t.id.slice(1)));
    expect(nums).toEqual(Array.from({ length: nums.length }, (_, i) => i + 1));
  });

  it("os identificadores do 1A.2 não se repetem e não reusam número retirado", () => {
    const nums = tarefas.filter((t) => t.incremento === "1A.2").map((t) => Number(t.id.slice(1)));
    // Não são contínuos de propósito: T123, T124 e T137 foram RETIRADAS na
    // revisão de 2026-08-27, e T193 fica fora deste marco. Identificador
    // retirado não é reusado — reusar faria o histórico apontar para outra
    // coisa. O que não pode haver é repetição.
    expect(new Set(nums).size).toBe(nums.length);
    const retirados = [123, 124, 137];
    expect(nums.filter((n) => retirados.includes(n))).toEqual([]);
  });

  /**
   * T217 · Todo caminho citado numa tarefa precisa EXISTIR.
   *
   * Quatro tarefas concluídas nomeavam arquivos que nunca foram criados — a
   * garantia existia noutro arquivo, e o registro apontava para o vazio. Quem
   * fosse conferir a rastreabilidade encontraria ausência onde havia trabalho
   * feito, e concluiria o contrário do que aconteceu.
   *
   * A correção de 2026-08-30 arrumou as quatro linhas; este teste impede que a
   * arrumação decaia. Sem ele, a próxima divergência de caminho volta a passar
   * despercebida — foi assim que estas quatro chegaram até a convergência.
   */
  it("todo arquivo citado nas tarefas existe, ou é declarado como caminho corrigido", () => {
    const RE = /`((?:apps|db|deploy|packages|docs|specs)\/[A-Za-z0-9/._-]+\.(?:ts|tsx|sql|md|sh|py|yaml|yml))`/g;

    const ausentes: string[] = [];
    for (const t of tarefas) {
      // Uma linha que declara a correção CITA o caminho antigo de propósito —
      // é assim que a divergência fica registrada. Documentar a ausência não
      // pode ser o que reprova o gate.
      if (/nunca existiu|correção de caminho/i.test(t.corpo)) continue;
      for (const m of t.corpo.matchAll(RE)) {
        const caminho = m[1]!;
        // T193 está fora deste marco por decisão: o ADR que ela desenharia
        // depende de repositório remoto e runner self-hosted.
        if (t.id === "T193") continue;
        if (!existsSync(join(RAIZ, caminho))) ausentes.push(`${t.id}: ${caminho}`);
      }
    }

    expect(ausentes, `tarefas citando arquivo inexistente: ${ausentes.join(", ")}`).toEqual([]);
  });

  it("nenhum identificador é compartilhado entre incrementos", () => {
    const porIncremento = Object.keys(INCREMENTOS).map((inc) => ({
      inc,
      ids: new Set(tarefas.filter((t) => t.incremento === inc).map((t) => t.id)),
    }));
    const colididos: string[] = [];
    for (let i = 0; i < porIncremento.length; i++) {
      for (let j = i + 1; j < porIncremento.length; j++) {
        const a = porIncremento[i]!;
        const b = porIncremento[j]!;
        for (const id of a.ids) {
          if (b.ids.has(id)) colididos.push(`${id} (${a.inc} ∩ ${b.inc})`);
        }
      }
    }
    expect(colididos, `identificadores repetidos entre incrementos: ${colididos.join(", ")}`)
      .toEqual([]);
  });
});
