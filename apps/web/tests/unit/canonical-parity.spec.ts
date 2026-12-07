import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { formaCanonica, payloadHash, VERSAO_CANONICA } from "@/lib/audit/canonical.js";
import { VETORES } from "./canonical-vectors.js";

/**
 * T186 · Paridade entre a forma canônica em TypeScript e em Python (ADR-0013).
 *
 * As duas implementações precisam produzir o MESMO hash para a mesma entrada.
 * Se divergirem, a aplicação passa a chamar de adulteração um evento íntegro
 * emitido pelo worker — e o evento legítimo é recusado para sempre, porque a
 * trilha não aceita correção.
 *
 * O vetor vive em `contracts/canonical-vectors.json` justamente para que os dois
 * lados sejam verificados contra o mesmo alvo, sem um teste precisar do
 * interpretador do outro. `pytest apps/worker/tests/test_canonical_parity.py`
 * confere o lado Python contra este mesmo arquivo.
 */
const CAMINHO = resolve(
  import.meta.dirname,
  "../../../../specs/001a2-endurecimento-fronteira/contracts/canonical-vectors.json",
);

/** Cópia embutida na imagem do worker — ver `worker-contracts.spec.ts`. */
const COPIA_WORKER = resolve(
  import.meta.dirname,
  "../../../worker/tests/vectors/canonical-vectors.json",
);

const gerado = {
  versao_canonica: VERSAO_CANONICA,
  vetores: VETORES.map((v) => ({
    nome: v.nome,
    evento: v.evento,
    forma_canonica: formaCanonica(v.evento),
    payload_hash: payloadHash(v.evento),
  })),
};

describe("paridade da forma canônica (TS ↔ Python)", () => {
  it("o contrato de vetores existe e confere com a implementação TypeScript", () => {
    // Regeneração explícita, nunca automática: um vetor que se reescreve sozinho
    // aceitaria calado qualquer mudança de hash, e a divergência que ele existe
    // para pegar passaria despercebida.
    if (process.env.ATUALIZAR_VETORES === "1") {
      const conteudo = JSON.stringify(gerado, null, 2) + "\n";
      writeFileSync(CAMINHO, conteudo);
      // A cópia que viaja na imagem do worker é regravada JUNTO. Atualizar só o
      // contrato deixaria o gate Python medindo contra um alvo velho, e a
      // divergência apareceria como conflito de integridade em produção.
      writeFileSync(COPIA_WORKER, conteudo);
    }
    expect(existsSync(CAMINHO)).toBe(true);
    expect(JSON.parse(readFileSync(CAMINHO, "utf8"))).toEqual(gerado);
  });

  it("todo vetor tem hash distinto — vetores iguais não provariam nada", () => {
    const hashes = gerado.vetores
      .filter((v) => v.nome !== "fuso_deslocado")
      .map((v) => v.payload_hash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("o vetor de fuso deslocado tem o MESMO hash do mínimo", () => {
    const m = gerado.vetores.find((v) => v.nome === "minimo")!;
    const f = gerado.vetores.find((v) => v.nome === "fuso_deslocado")!;
    expect(f.payload_hash).toBe(m.payload_hash);
  });
});
