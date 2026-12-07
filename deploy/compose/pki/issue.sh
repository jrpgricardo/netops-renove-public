#!/usr/bin/env bash
# Autoridade certificadora interna da instalação (FR-032, ADR-0010).
#
# Emite a CA e os certificados de serviço da aplicação e do worker. Roda ANTES
# do `docker compose up`: nenhum contêiner emite a própria identidade, e os
# certificados são montados somente leitura.
#
# Reproduzível: rodar duas vezes em diretório limpo produz uma cadeia válida das
# duas vezes, sem depender de nenhum artefato anterior. Nada aqui é versionado —
# o diretório inteiro está no .gitignore e fora da varredura de segredos, por
# caminho de artefato (T104).
#
# Uso:
#   ./issue.sh            emite o que faltar (idempotente)
#   ./issue.sh rotate     re-emite as folhas, preservando a CA
#   ./issue.sh verify     valida a cadeia de cada folha contra a CA
set -euo pipefail

cd "${PKI_DIR:-$(dirname "$0")}"

CA_DAYS=3650
LEAF_DAYS=365
SERVICES=("app:web" "worker:worker" "awx-lab:awx-lab")   # arquivo:DNS

log() { printf '  %s\n' "$*"; }

ensure_ca() {
  if [[ -f ca.crt && -f ca.key ]]; then
    log "CA já existe — preservada"
    return
  fi
  log "emitindo CA interna"
  openssl req -x509 -newkey rsa:4096 -sha256 -days "$CA_DAYS" -nodes \
    -keyout ca.key -out ca.crt \
    -subj "/O=NetOps/OU=Instalacao/CN=NetOps CA Interna" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
  chmod 600 ca.key
}

issue_leaf() {
  local name="$1" dns="$2"
  log "emitindo certificado de serviço: $name (CN=$dns)"
  openssl req -newkey rsa:2048 -sha256 -nodes \
    -keyout "$name.key" -out "$name.csr" \
    -subj "/O=NetOps/OU=Servico/CN=$dns" 2>/dev/null
  openssl x509 -req -in "$name.csr" -CA ca.crt -CAkey ca.key -CAcreateserial \
    -out "$name.crt" -days "$LEAF_DAYS" -sha256 \
    -extfile <(printf 'subjectAltName=DNS:%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth,clientAuth\nbasicConstraints=CA:FALSE\n' "$dns") 2>/dev/null
  rm -f "$name.csr"
  chmod 644 "$name.crt"

  chmod 600 "$name.key"
  atribuir_dono "$name"
}

# A chave privada é legível só pelo dono — mas QUEM é o dono importa: os
# contêineres rodam como usuários não-root, e um arquivo 600 do usuário do host
# é ilegível para eles. O serviço sobe e morre com "Permission denied" ao
# carregar a própria chave, e o sintoma não diz que o problema é dono de arquivo.
#
#   worker.key → 10001, o usuário não-root da imagem do worker
#   app.key    → 1000,  o usuário `node` da imagem da aplicação
#
# A da aplicação entrou em 2026-08-29, na validação ponta a ponta do mTLS
# (B-011): a escuta interna de `web:3443` lê `app.key` na subida e o contêiner
# morria com `EACCES` — o mesmo modo de falha do worker, no outro serviço, e
# igualmente mudo sobre a causa. Antes disso `app.key` não era lida por ninguém,
# e o defeito ficou latente.
#
# Roda TAMBÉM quando a folha é preservada: emitir e atribuir dono são atos
# diferentes, e amarrá-los deixava a instalação existente sem correção. Foi o
# que aconteceu em 2026-08-29 — a chave já existia, o `issue` pulou, e o `web`
# continuou morrendo com `EACCES`.
atribuir_dono() {
  local name="$1" dono=""
  case "$name" in
    worker) dono="10001:10001" ;;
    app)    dono="1000:1000" ;;
    awx-lab) dono="10101:10101" ;;
  esac
  [ -n "$dono" ] || return 0
  [ -f "$name.key" ] || return 0

  if [ "$(stat -c '%u:%g' "$name.key")" = "$dono" ]; then
    return 0
  fi
  if chown "$dono" "$name.key" 2>/dev/null; then
    log "$name.key atribuída ao uid ${dono%%:*} (usuário do contêiner)"
  else
    log "AVISO: rode como root para atribuir $name.key ao uid ${dono%%:*},"
    log "       ou o serviço não conseguirá ler a própria chave"
  fi
}

verify_chain() {
  local ok=0
  for entry in "${SERVICES[@]}"; do
    local name="${entry%%:*}"
    if openssl verify -CAfile ca.crt "$name.crt" >/dev/null 2>&1; then
      local fp; fp=$(openssl x509 -in "$name.crt" -noout -fingerprint -sha256 | cut -d= -f2)
      local nb; nb=$(openssl x509 -in "$name.crt" -noout -enddate | cut -d= -f2)
      log "OK  $name.crt  expira em $nb"
      log "    fingerprint SHA-256: $fp"
    else
      log "FALHA  $name.crt não valida contra a CA"
      ok=1
    fi
  done
  return $ok
}

case "${1:-issue}" in
  issue)
    ensure_ca
    for entry in "${SERVICES[@]}"; do
      name="${entry%%:*}"; dns="${entry##*:}"
      if [[ -f "$name.crt" && -f "$name.key" ]]; then
        log "$name já existe — preservado"
        atribuir_dono "$name"
        continue
      fi
      issue_leaf "$name" "$dns"
    done
    verify_chain
    ;;
  rotate)
    ensure_ca
    log "rotação: as folhas são substituídas, a CA permanece"
    for entry in "${SERVICES[@]}"; do
      name="${entry%%:*}"; dns="${entry##*:}"
      issue_leaf "$name" "$dns"
    done
    verify_chain
    ;;
  verify)
    verify_chain
    ;;
  *)
    echo "uso: $0 [issue|rotate|verify]" >&2
    exit 2
    ;;
esac
