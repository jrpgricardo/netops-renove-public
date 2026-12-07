#!/usr/bin/env sh
# T121 · Habilita o motor Transit e cria a chave de assinatura da claim interna.
#
# Roda UMA VEZ, na instalação, com token administrativo — não pelo papel da
# aplicação, que não pode criar nem configurar chave.
#
# A chave é criada SEM `exportable` e SEM `allow_plaintext_backup`. As duas
# propriedades são IMUTÁVEIS no Transit: uma chave criada assim nunca pode ser
# tornada exportável depois. É isso que faz a garantia valer por construção, e
# não por política que alguém possa afrouxar numa madrugada de incidente.
#
# Uso:  BAO_ADDR=... BAO_TOKEN=<admin> ./bootstrap-transit.sh
set -eu

KEY="${BAO_CLAIM_KEY:-netops-claim}"
SAIDA="${1:-}"

: "${BAO_ADDR:?defina BAO_ADDR}"
: "${BAO_TOKEN:?defina BAO_TOKEN (token administrativo, não o da aplicação)}"

api() {
  metodo="$1"; caminho="$2"; corpo="${3:-}"
  if [ -n "$corpo" ]; then
    curl -sS -f -X "$metodo" -H "X-Vault-Token: $BAO_TOKEN" \
      -H 'content-type: application/json' -d "$corpo" "$BAO_ADDR/v1/$caminho"
  else
    curl -sS -f -X "$metodo" -H "X-Vault-Token: $BAO_TOKEN" "$BAO_ADDR/v1/$caminho"
  fi
}

# Idempotente: habilitar duas vezes devolve erro que não é problema.
api POST sys/mounts/transit '{"type":"transit"}' >/dev/null 2>&1 \
  && echo "  motor transit habilitado" \
  || echo "  motor transit já estava habilitado"

# ed25519: assinatura de 64 bytes, sem curva nem padding a escolher errado.
api POST "transit/keys/$KEY" '{"type":"ed25519","exportable":false,"allow_plaintext_backup":false}' >/dev/null 2>&1 \
  && echo "  chave $KEY criada (não exportável)" \
  || echo "  chave $KEY já existia"

# Confirma que a exportação é RECUSADA. Sem esta verificação, a instalação
# poderia subir com uma chave exportável criada por engano, e a garantia seria
# uma frase no README em vez de uma propriedade do cofre.
if api GET "transit/export/signing-key/$KEY" >/dev/null 2>&1; then
  echo "ERRO: a chave $KEY é EXPORTÁVEL. Recrie-a com exportable=false." >&2
  exit 1
fi
echo "  exportação da chave privada recusada pelo cofre — correto"

# Materializa a chave PÚBLICA de cada versão, para o worker montar somente
# leitura. Pública não é segredo: o worker verifica, não assina.
if [ -n "$SAIDA" ]; then
  mkdir -p "$SAIDA"
  api GET "transit/keys/$KEY" | python3 -c '
import json, sys, pathlib
destino = pathlib.Path(sys.argv[1]); nome = sys.argv[2]
chaves = json.load(sys.stdin)["data"]["keys"]
for versao, dados in chaves.items():
    pub = dados["public_key"] if isinstance(dados, dict) else dados
    (destino / f"{nome}.v{versao}.pub").write_text(pub + "\n")
    print(f"  chave pública v{versao} escrita")
' "$SAIDA" "$KEY"
fi
