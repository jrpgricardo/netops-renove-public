# T058 · Política do papel da APLICAÇÃO (SR-001, SR-007, SR-008).
#
# A regra que este arquivo existe para impor: a aplicação escreve segredo e
# nunca o lê. `create` e `update` em `secret/data/*` permitem gravar; `read`
# está ausente — e ausente é diferente de negado. Uma capacidade que não consta
# não pode ser exercida, e nenhuma alteração acidental de outra política a
# concede de volta.
#
# Ler METADADOS é permitido e necessário: a revogação precisa contar quantas
# versões destruiu. Metadado não é valor, e a distinção é visível na trilha do
# próprio cofre — operações sobre `secret/metadata/*` aparecem separadas de
# operações sobre `secret/data/*`, que é o que SC-009 verifica.
#
# O caminho carrega organização e ambiente por construção
# (`org/<uuid>/env/<uuid>/credential/<apelido>`). Num deploy multi-tenant com
# tokens por escopo, esta política vira o molde: troca-se o glob por
# `org/<uuid do tenant>/env/+/credential/*` e a fronteira passa a ser imposta
# pelo cofre, não pela aplicação.

# Escrita e rotação. Sem `read`: o valor entra e não sai (SR-008).
path "secret/data/org/+/env/+/credential/*" {
  capabilities = ["create", "update"]
}

# Metadados: leitura para contar versões, delete para a destruição
# irreversível de FR-051. `delete` aqui apaga o caminho inteiro e todas as
# versões — diferente de `delete` em `secret/data/*`, que seria reversível por
# `undelete` e, por isso, não é concedido em lugar nenhum desta política.
path "secret/metadata/org/+/env/+/credential/*" {
  capabilities = ["read", "list", "delete"]
}

# Sondagem de saúde do cofre, para a superfície de estado operacional.
path "sys/health" {
  capabilities = ["read"]
}

# T121 · Assinatura da claim interna pelo motor Transit.
#
# A aplicação ASSINA e nunca lê a chave. `update` em `transit/sign/*` envia
# bytes e recebe assinatura; a chave privada não atravessa esta fronteira em
# momento nenhum — é a mesma postura de `secret/data/*`, aplicada ao material
# que autentica a fronteira em vez do que autentica o equipamento.
path "transit/sign/netops-claim" {
  capabilities = ["update"]
}

# Metadado da chave: `latest_version` para o `kid` do JWT e a chave PÚBLICA para
# materializar o arquivo que o worker monta. Público não é segredo, e a leitura
# aqui não alcança material privado — o Transit simplesmente não o devolve.
path "transit/keys/netops-claim" {
  capabilities = ["read"]
}

# T166 · Assinatura do corpo do webhook, uma chave POR DESTINO.
#
# Aprovado pelo responsável pelo produto em 2026-08-29. A ADR-0011 pede
# "segredo por endpoint, guardado no cofre, referenciado por secret_ref"; a
# Constitution proíbe qualquer caminho de leitura de valor de segredo na
# aplicação. As duas coisas só são verdadeiras ao mesmo tempo se quem assina for
# o COFRE: a aplicação manda os bytes e recebe o HMAC, e a chave nunca atravessa
# esta fronteira — mesma postura de `secret/data/*` e de `transit/sign`.
#
# Uma chave por destino, e não uma da instalação: se o segredo de um receptor
# vazar, o comprometimento para nele. Rotacionar é `transit/keys/.../rotate`,
# ato administrativo fora deste papel — a aplicação assina e nada mais.
path "transit/hmac/netops-webhook-*" {
  capabilities = ["update"]
}

# Metadado das chaves de webhook: `latest_version`, para que a assinatura possa
# declarar com que versão foi feita e o receptor sobreviva a uma rotação.
path "transit/keys/netops-webhook-*" {
  capabilities = ["read"]
}

path "transit/keys/netops-webhook-*/config" {
  capabilities = ["deny"]
  # Nem a aplicação torna exportável a chave de assinatura de webhook, nem
  # afrouxa sua configuração. Vale o mesmo que para `netops-claim`.
}

# Negativas explícitas do Transit. Redundantes com a ausência acima, e é essa a
# intenção: se alguém ampliar um glob sem perceber, estas linhas continuam
# barrando o caminho que não pode existir.
path "transit/export/*" {
  capabilities = ["deny"]
  # A chave de assinatura é criada com exportable=false, propriedade IMUTÁVEL:
  # o cofre recusa a exportação por construção. Esta linha é a segunda barreira,
  # para o caso de alguém criar outra chave sem essa propriedade.
}

path "transit/keys/netops-claim/config" {
  capabilities = ["deny"]
  # Nem a aplicação torna a chave exportável depois, nem afrouxa a versão
  # mínima aceita. Configurar a chave é ato administrativo, fora deste papel.
}

path "transit/datakey/*" {
  capabilities = ["deny"]
  # `datakey` devolve material de chave em texto claro. Não existe uso legítimo
  # dele nesta aplicação, e a ausência precisa ser explícita.
}

# Negativas explícitas. Redundantes com a ausência acima — e é essa a
# intenção: se alguém ampliar um glob sem perceber, estas linhas continuam
# barrando o caminho que não pode existir.
path "secret/data/*" {
  capabilities = ["deny"]
  # Nenhuma capacidade de leitura de valor, em nenhum caminho, para este papel.
}

path "sys/audit/*" {
  capabilities = ["deny"]
  # A aplicação não configura nem apaga o dispositivo de auditoria do cofre:
  # a trilha que comprova a ausência de leitura (SC-009) não pode estar sob
  # controle de quem ela audita.
}
