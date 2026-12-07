/**
 * Mensagens sanitizadas para a UI — descrevem a regra, nunca o valor recebido.
 */

const POR_CODIGO: Record<string, string> = {
  requisicao_malformada: "Revise os campos informados e tente novamente.",
  destino_nao_autorizado:
    "Endereço fora da allowlist de destinos autorizados neste ambiente.",
  nao_encontrado: "Dispositivo não encontrado neste escopo.",
  sem_permissao: "Sem permissão para esta operação.",
};

const POR_MOTIVO: Record<string, string> = {
  endereco_vazio: "Informe o endereço de gerenciamento.",
  credencial_embutida: "Use apenas host ou IP — credenciais são vinculadas separadamente.",
  plataforma_invalida: "Combinação fabricante/plataforma inválida no catálogo.",
};

export function mensagemErroApi(codigo: string): string {
  if (codigo.startsWith("dispositivo_invalido:")) {
    const motivo = codigo.slice("dispositivo_invalido:".length);
    return POR_MOTIVO[motivo] ?? "Cadastro recusado — revise os campos.";
  }
  if (codigo.startsWith("endereco_duplicado:")) {
    return "Já existe dispositivo ativo com este endereço e porta neste ambiente.";
  }
  return POR_CODIGO[codigo] ?? "Operação recusada. Tente novamente ou contate o administrador.";
}
