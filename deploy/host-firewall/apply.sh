#!/usr/bin/env bash
# Aplica e VALIDA a política de isolamento do worker (T187, ADR-0010).
#
# Desde 2026-08-27 a política vive na chain DOCKER-USER, aplicada por
# netops-isolation.sh — e não mais numa chain nftables própria, que teria ordem
# de avaliação indefinida em relação às chains do Docker. Este script continua
# sendo o ponto de entrada: confere o ambiente, delega, e falha fechada.
#
# Falha fechada: se a política não puder ser aplicada ou validada, sai diferente
# de zero e a instalação NÃO deve subir. Subir sem ela devolveria em silêncio a
# rota que ela existe para fechar.
#
# Uso:
#   sudo ./apply.sh          aplica e valida
#   sudo ./apply.sh verify   apenas valida o que está carregado
#   sudo ./apply.sh remove   remove APENAS as regras deste projeto
set -euo pipefail

cd "$(dirname "$0")"

DATA_BRIDGE="netops-data0"
EDGE_BRIDGE="netops-edge0"
POLITICA="./netops-isolation.sh"

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
ok()  { printf '  OK  %s\n' "$*"; }

precondicoes() {
  [[ "$(uname -s)" == "Linux" ]] || die "ambiente não homologado: esta política exige Linux com nftables.
       Docker Desktop e OrbStack NÃO garantem o isolamento por IP — ver deploy/host-firewall/README.md."
  if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    case "${ID:-}:${VERSION_ID%%.*}" in
      ubuntu:2[2-9]|ubuntu:[3-9][0-9]|debian:1[2-9]|debian:[2-9][0-9]) : ;;
      *) die "distribuição '${ID:-?} ${VERSION_ID:-?}' não homologada — Ubuntu Server 22.04+ ou Debian 12" ;;
    esac
  fi
  command -v iptables >/dev/null || die "iptables não encontrado"
  [[ "$(id -u)" -eq 0 ]] || die "aplique como root: as regras vivem no host, não no contêiner."
  [[ -x "$POLITICA" ]] || die "$POLITICA não encontrado ou sem permissão de execução"
}

bridges_existem() {
  # As bridges têm nome FIXO no docker-compose.yml. Se não existem, as redes não
  # foram criadas — aplicar agora carregaria regras que não casam com nada, e o
  # operador leria "aplicada" sem que ela contivesse coisa alguma.
  local faltando=0 br
  for br in "$DATA_BRIDGE" "$EDGE_BRIDGE"; do
    if ip link show "$br" >/dev/null 2>&1; then
      ok "bridge $br presente"
    else
      printf '  FALTA  bridge %s\n' "$br" >&2
      faltando=1
    fi
  done
  [[ $faltando -eq 0 ]] || die "crie as redes antes:  docker compose -f ../compose/docker-compose.yml up --no-start"
}

case "${1:-apply}" in
  apply)
    precondicoes; bridges_existem
    "$POLITICA" apply || die "falha ao aplicar a política — a instalação NÃO deve subir"
    printf '\nPolítica aplicada e validada. Rode tests/test_isolation.sh para provar o bloqueio.\n' ;;
  verify) precondicoes; "$POLITICA" verify ;;
  remove) precondicoes; "$POLITICA" remove ;;
  *)      die "uso: $0 [apply|verify|remove]" ;;
esac
