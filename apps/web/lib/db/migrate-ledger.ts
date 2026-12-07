/**
 * Ledger das migrações. Puro: não abre banco.
 * O checksum é do arquivo SQL. Divergência depois de aplicado aborta;
 * não reaplica SQL histórico.
 */
import { createHash } from "node:crypto";

export function sha256Texto(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

export function prefixoMigration(nome: string): string | null {
  const m = /^(\d+)_/.exec(nome);
  return m?.[1] ?? null;
}

/** Prefixos numéricos repetidos. A ordem lexicográfica do nome não desempata. */
export function prefixosDuplicados(arquivos: readonly string[]): string[] {
  const visto = new Map<string, string>();
  const dups: string[] = [];
  for (const arquivo of [...arquivos].sort()) {
    const prefixo = prefixoMigration(arquivo);
    if (!prefixo) continue;
    const anterior = visto.get(prefixo);
    if (anterior) dups.push(`${prefixo}: ${anterior}, ${arquivo}`);
    else visto.set(prefixo, arquivo);
  }
  return dups;
}

export type AcaoLedger = "aplicar" | "pular" | "selar" | "divergiu";

/**
 * Já aplicada sem checksum: sela o arquivo atual uma vez (linhas anteriores
 * à coluna). Checksum presente e diferente: divergiu, sem reexecutar.
 */
export function decidirReexecucao(input: {
  aplicada: boolean;
  checksumGuardado: string | null;
  checksumAtual: string;
}): AcaoLedger {
  if (!input.aplicada) return "aplicar";
  if (!input.checksumGuardado) return "selar";
  if (input.checksumGuardado !== input.checksumAtual) return "divergiu";
  return "pular";
}
