/**
 * Normalização do DN apresentado no certificado para a forma **RFC 2253**
 * (B-011, risco carregado de T131).
 *
 * O `subject_dn` em `service_identity` é o que o operador extraiu com
 * `openssl x509 -nameopt RFC2253`, e a verificação compara **literalmente** —
 * de propósito: comparar DN por partes convida a igualdades frouxas, e uma
 * fronteira de identidade não é lugar para "quase igual".
 *
 * Só que o Node entrega a mesma identidade em OUTRA forma:
 *
 *   openssl -nameopt RFC2253 →  "CN=worker,OU=Servico,O=NetOps"
 *   X509Certificate.subject  →  "O=NetOps\nOU=Servico\nCN=worker"
 *
 * Mesma identidade, duas representações — ordem invertida e separador
 * diferente. Sem esta conversão, a fronteira recusa **certificado válido** e a
 * mensagem diz `identidade_desconhecida`, mandando quem investiga procurar um
 * registro que existe. Medido na VM homologada em 2026-08-29, com a PKI da
 * instalação.
 */

/**
 * Converte o `subject` do `X509Certificate` do Node para RFC 2253.
 *
 * @param {string} assunto forma do Node: um RDN por linha, do mais geral ao mais específico
 * @returns {string} forma RFC 2253: do mais específico ao mais geral, separado por vírgula
 */
export function normalizarDnRfc2253(assunto) {
  return String(assunto ?? "")
    .split("\n")
    .map((parte) => parte.trim())
    .filter(Boolean)
    .reverse()
    .join(",");
}

/**
 * Impressão SHA-256 sem separador e em minúsculas.
 *
 * O Node entrega `AA:BB:…`; a comparação em `verify.ts` já normaliza dos dois
 * lados, mas normalizar aqui também mantém a trilha com uma forma só — dois
 * formatos na mesma coluna transformam qualquer busca por impressão em
 * adivinhação.
 *
 * @param {string} impressao
 * @returns {string}
 */
export function normalizarImpressao(impressao) {
  return String(impressao ?? "").replaceAll(":", "").toLowerCase();
}
