#!/usr/bin/env sh
# T166 · Cria a chave de assinatura de UM destino de webhook (FR-043, ADR-0011).
#
# Roda na instalação, com token administrativo — não pelo papel da aplicação,
# que assina e nada mais. A separação é a mesma da chave da claim: criar e
# configurar é ato de plataforma; usar é da aplicação.
#
# UMA CHAVE POR DESTINO. Se o segredo de um receptor vazar, o comprometimento
# para nele. O nome vem do `secret_ref` registrado em `webhook_endpoint`, com o
# prefixo que a política autoriza (`netops-webhook-*`).
#
# A chave é HMAC e é criada SEM `exportable` e SEM `allow_plaintext_backup` —
# as duas propriedades são IMUTÁVEIS no Transit. A aplicação nunca lê o segredo:
# ela envia os bytes a `transit/hmac/<chave>` e recebe a assinatura. Não existe
# caminho de leitura, aqui nem em lugar nenhum (SR-008).
#
# Uso:  BAO_ADDR=... BAO_TOKEN=<admin> ./webhook-key.sh <secret_ref>
# Rotação: BAO_ADDR=... BAO_TOKEN=<admin> ./webhook-key.sh <secret_ref> rotate
set -eu

REF="${1:?informe o secret_ref registrado no endpoint}"
ACAO="${2:-criar}"

: "${BAO_ADDR:?defina BAO_ADDR}"
: "${BAO_TOKEN:?defina BAO_TOKEN (token administrativo, não o da aplicação)}"

# Mesma neutralização de `lib/alerting/signer.ts`: o glob da política termina em
# `*`, e um caractere de caminho na referência atravessaria para onde ela não
# pretendia ir.
NOME="netops-webhook-$(printf '%s' "$REF" | tr -c 'A-Za-z0-9_-' '-' | cut -c1-100)"

api() {
  metodo="$1"; caminho="$2"; corpo="${3:-}"
  if [ -n "$corpo" ]; then
    curl -sS -f -X "$metodo" -H "X-Vault-Token: $BAO_TOKEN" \
      -H 'content-type: application/json' -d "$corpo" "$BAO_ADDR/v1/$caminho"
  else
    curl -sS -f -X "$metodo" -H "X-Vault-Token: $BAO_TOKEN" "$BAO_ADDR/v1/$caminho"
  fi
}

case "$ACAO" in
  criar)
    # `key_size` é OBRIGATÓRIO para chave HMAC no Transit — sem ele o cofre
    # responde "invalid key size for HMAC key, must be between 32 and 512
    # bytes". 32 bytes é o tamanho do bloco do SHA-256, que é o algoritmo que a
    # aplicação usa; mais que isso não acrescenta força à assinatura.
    #
    # Sem `2>/dev/null` engolindo a saída: a primeira versão deste script
    # mascarava o erro acima com "já existia", e a instalação subia sem a chave
    # — a falha só aparecia na primeira tentativa de entrega.
    if api POST "transit/keys/$NOME" \
         '{"type":"hmac","key_size":32,"exportable":false,"allow_plaintext_backup":false}' \
         >/dev/null; then
      echo "  chave $NOME criada (não exportável)"
    elif api GET "transit/keys/$NOME" >/dev/null 2>&1; then
      echo "  chave $NOME já existia"
    else
      echo "ERRO: não foi possível criar nem encontrar a chave $NOME." >&2
      exit 1
    fi

    # Confirma que a exportação é RECUSADA. Sem esta verificação, a instalação
    # poderia subir com uma chave exportável criada por engano, e a garantia
    # seria uma frase no README em vez de uma propriedade do cofre.
    if api GET "transit/export/hmac-key/$NOME" >/dev/null 2>&1; then
      echo "ERRO: a chave $NOME é EXPORTÁVEL. Recrie-a com exportable=false." >&2
      exit 1
    fi
    echo "  exportação recusada pelo cofre — correto"
    ;;
  rotate)
    # Rotacionar não invalida assinaturas antigas: as versões anteriores
    # continuam verificáveis, e a assinatura declara com qual versão foi feita.
    api POST "transit/keys/$NOME/rotate" '{}' >/dev/null
    echo "  chave $NOME rotacionada; a versão anterior continua verificável"
    ;;
  *)
    echo "uso: $0 <secret_ref> [criar|rotate]" >&2
    exit 2
    ;;
esac
