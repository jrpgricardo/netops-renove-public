#!/usr/bin/env bash
# Administração de identidades de serviço (T119, FR-033, ADR-0010).
#
# Envoltório do db/admin/service_identity.sql. Existe para uma coisa que o SQL
# sozinho não faz bem: extrair `subject_dn` e a impressão SHA-256 DO PRÓPRIO
# CERTIFICADO, em vez de o operador copiá-los à mão. Copiar à mão é onde o dedo
# erra um caractere e a fronteira passa a recusar sem que ninguém entenda.
#
# O QUE ESTE SCRIPT NUNCA FAZ: ler chave privada, imprimir certificado, aceitar
# senha ou token por argumento. Ele lê o certificado PÚBLICO, extrai dois campos
# públicos e os passa adiante.
#
# Uso:
#   ./service-identity.sh registrar  worker-1 ../pki/worker.crt "preflight.run,audit.ingest"
#   ./service-identity.sh rotacionar worker-1 ../pki/worker.crt
#   ./service-identity.sh revogar    worker-1
#   ./service-identity.sh listar
#
# A URL do banco vem de OWNER_URL no ambiente. Passá-la por argumento a
# deixaria no histórico do shell.
set -euo pipefail

cd "$(dirname "$0")"
SQL="../../../db/admin/service_identity.sql"

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }

[[ -n "${OWNER_URL:-}" ]] || die "defina OWNER_URL no ambiente (papel netops_owner).
       Não passe a URL por argumento: ela ficaria no histórico do shell."
command -v psql >/dev/null || die "psql não encontrado"
[[ -f "$SQL" ]] || die "$SQL não encontrado"

acao="${1:-listar}"

# Extrai do certificado o que é público, e só isso.
extrair() {
  local cert="$1"
  [[ -f "$cert" ]] || die "certificado não encontrado: $cert"
  command -v openssl >/dev/null || die "openssl não encontrado"
  # `-noout` em todas as chamadas: o conteúdo do certificado nunca é impresso.
  SUBJECT_DN=$(openssl x509 -in "$cert" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
  FINGERPRINT=$(openssl x509 -in "$cert" -noout -fingerprint -sha256 | cut -d= -f2)
  [[ -n "$SUBJECT_DN" && -n "$FINGERPRINT" ]] || die "não foi possível ler subject/impressão de $cert"
  printf '  subject: %s\n  sha256:  %s\n' "$SUBJECT_DN" "$FINGERPRINT"
}

case "$acao" in
  registrar)
    nome="${2:?informe o nome da identidade}"
    cert="${3:?informe o caminho do certificado}"
    acoes="${4:?informe as ações autorizadas, separadas por vírgula}"
    extrair "$cert"
    psql "$OWNER_URL" -v ON_ERROR_STOP=1 \
      -v acao=registrar -v nome="$nome" \
      -v subject_dn="$SUBJECT_DN" -v fingerprint="$FINGERPRINT" \
      -v acoes="{$acoes}" -f "$SQL"
    ;;
  rotacionar)
    nome="${2:?informe o nome da identidade}"
    cert="${3:?informe o caminho do NOVO certificado}"
    extrair "$cert"
    psql "$OWNER_URL" -v ON_ERROR_STOP=1 \
      -v acao=rotacionar -v nome="$nome" \
      -v subject_dn="" -v fingerprint="$FINGERPRINT" -v acoes="{}" -f "$SQL"
    ;;
  revogar)
    nome="${2:?informe o nome da identidade}"
    # Revogação é irreversível: a confirmação é explícita e advertida, como a de
    # credencial no 1A.1. Não existe reativação — registre uma identidade nova.
    printf 'REVOGAR a identidade "%s" é IRREVERSÍVEL. A fronteira passará a recusá-la.\n' "$nome"
    read -r -p 'Digite o nome da identidade para confirmar: ' confirmacao
    [[ "$confirmacao" == "$nome" ]] || die "confirmação não confere; nada foi alterado"
    psql "$OWNER_URL" -v ON_ERROR_STOP=1 \
      -v acao=revogar -v nome="$nome" \
      -v subject_dn="" -v fingerprint="" -v acoes="{}" -f "$SQL"
    ;;
  listar)
    psql "$OWNER_URL" -v ON_ERROR_STOP=1 \
      -v acao=listar -v nome="" -v subject_dn="" \
      -v fingerprint="" -v acoes="{}" -f "$SQL"
    ;;
  *)
    die "uso: $0 [registrar|rotacionar|revogar|listar] ..."
    ;;
esac
