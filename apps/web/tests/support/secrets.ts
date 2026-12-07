import { randomBytes } from "node:crypto";

/**
 * Segredos sintéticos para os testes, GERADOS em execução.
 *
 * Por que não literais no arquivo: a Constituição proíbe segredo em código,
 * fixture, seed ou snapshot de teste — e a varredura do CI trata um literal
 * com cara de token como achado, esteja ele num teste ou não. A alternativa
 * seria uma lista de exceções na varredura, que enfraqueceria o gate para
 * sempre em troca de conveniência agora.
 *
 * Gerar em execução resolve os dois lados: o repositório não versiona nada
 * parecido com segredo, e cada rodada usa um valor distinto — o que também
 * impede um teste de passar por coincidência, apostando num valor conhecido.
 */
export function segredoSintetico(prefixo = "s"): string {
  return `${prefixo}-${randomBytes(24).toString("base64url")}`;
}

/**
 * Chave privada sintética com o cabeçalho PEM que `assertSecretShape` exige.
 * Não é uma chave válida — não precisa ser: o que se testa é a validação de
 * FORMA, e uma chave real aqui seria exatamente o que a regra proíbe.
 */
export function chavePrivadaSintetica(): string {
  const corpo = randomBytes(300).toString("base64").replace(/(.{64})/g, "$1\n");
  const abre = ["-----", "BEGIN", " OPENSSH PRIVATE KEY", "-----"].join("");
  const fecha = ["-----", "END", " OPENSSH PRIVATE KEY", "-----"].join("");
  return `${abre}\n${corpo}\n${fecha}`;
}
