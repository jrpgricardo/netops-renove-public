export const LINHA_OMITIDA = "[linha sensível omitida]";
export const BLOCO_OMITIDO = "[bloco privado omitido]";
const MARCADORES_OMISSAO = new Set([LINHA_OMITIDA, BLOCO_OMITIDO]);

const VALOR =
  /(\b(?:password|passwd|secret|community|passphrase|token|private-key|private_key)\b\s*[:=]?\s*)(\S+)/gi;
const PALAVRA = /\b(password|passwd|secret|community|token|private)\b/i;
const RESIDUO = /[A-Za-z0-9$+/]{8,}/;

/** Segunda passagem antes da resposta pública. Não devolve linha com valor reconhecível. */
export function reforcarMascara(linhas: string[]): { linhas: string[]; incompleto: boolean } {
  let incompleto = false;
  const saida = linhas.slice(0, 200).map((linha) => {
    const mascarada = linha.replace(VALOR, "$1***");
    const resto = mascarada.replace(PALAVRA, "").replaceAll("***", "");
    if (PALAVRA.test(linha) && RESIDUO.test(resto)) {
      incompleto = true;
      return LINHA_OMITIDA;
    }
    return mascarada;
  });
  return { linhas: saida, incompleto };
}

/** Tira a marca de omissão do diff público. A marca não é mudança de configuração. */
export function linhasDeDiff(linhas: string[]): string[] {
  return linhas.filter((linha) => !MARCADORES_OMISSAO.has(linha));
}
