#!/usr/bin/env bash
# T1028 · Allowlist TEMPORÁRIA lab AWX → web:3443 (DOCKER-USER).
#
# Autorização PM 2026-09-13: somente
#   ACCEPT 172.31.253.0/24 → 172.31.241.0/24 TCP dport 3443
#   DROP   172.31.253.0/24 → 172.31.241.0/24 (resto)
# Comments: netops-awxlab-callback:permite | netops-awxlab-callback:nega
#
# NÃO publica 3443 no host. NÃO 0.0.0.0/0. NÃO altera política persistente
# de produção (não chama iptables-save / netops-isolation apply de operação).
# Remover SEMPRE ao fim do ensaio — inclusive em falha (trap no chamador).
#
# Uso (VM Linux, sudo):
#   sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh apply
#   sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh remove
#   sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh status
#   bash deploy/host-firewall/awx-lab-callback-allowlist.sh dry-run
#   bash deploy/host-firewall/awx-lab-callback-allowlist.sh selftest
# SC-134: orquestrar via sc134-dual-vm.sh (não aplicar nesta preparação).
set -euo pipefail

CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
# Subnets parametrizáveis — stack isolado W3 usa 246→245; legado lab usa 253→241.
LAB_NET="${NETOPS_AWX_LAB_NET:-172.31.253.0/24}"
EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.241.0/24}"
PORT="${NETOPS_AWX_CALLBACK_PORT:-3443}"
TAG_PERMITE="${NETOPS_AWX_FW_TAG_PERMITE:-netops-awxlab-callback:permite}"
TAG_NEGA="${NETOPS_AWX_FW_TAG_NEGA:-netops-awxlab-callback:nega}"

acao="${1:-}"

requer_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    echo "precisa de root (sudo)" >&2
    exit 1
  fi
}

regra_existe() {
  local comment="$1"
  iptables -S "$CHAIN" 2>/dev/null | grep -F -- "$comment" >/dev/null
}

aplicar() {
  requer_root
  if ! iptables -L "$CHAIN" -n >/dev/null 2>&1; then
    echo "chain $CHAIN inexistente — subir Docker/Compose de produção antes" >&2
    exit 2
  fi
  if ! regra_existe "$TAG_PERMITE"; then
    iptables -I "$CHAIN" -s "$LAB_NET" -d "$EDGE_NET" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_PERMITE" -j ACCEPT
    echo "aplicada: $TAG_PERMITE"
  else
    echo "já presente: $TAG_PERMITE"
  fi
  if ! regra_existe "$TAG_NEGA"; then
    iptables -A "$CHAIN" -s "$LAB_NET" -d "$EDGE_NET" \
      -m comment --comment "$TAG_NEGA" -j DROP
    echo "aplicada: $TAG_NEGA"
  else
    echo "já presente: $TAG_NEGA"
  fi
}

# Remove por comment (ordem: tenta várias vezes até limpar duplicatas).
remover_por_comment() {
  local comment="$1"
  local n=0
  while regra_existe "$comment"; do
    # -D com a mesma especificação da regra
    if [[ "$comment" == "$TAG_PERMITE" ]]; then
      iptables -D "$CHAIN" -s "$LAB_NET" -d "$EDGE_NET" -p tcp --dport "$PORT" \
        -m comment --comment "$TAG_PERMITE" -j ACCEPT || true
    else
      iptables -D "$CHAIN" -s "$LAB_NET" -d "$EDGE_NET" \
        -m comment --comment "$TAG_NEGA" -j DROP || true
    fi
    n=$((n + 1))
    if [[ "$n" -gt 20 ]]; then
      echo "falha ao remover $comment após 20 tentativas" >&2
      return 1
    fi
  done
  echo "removida(s): $comment (passagens=$n)"
}

remover() {
  requer_root
  remover_por_comment "$TAG_PERMITE" || true
  remover_por_comment "$TAG_NEGA" || true
  if regra_existe "$TAG_PERMITE" || regra_existe "$TAG_NEGA"; then
    echo "ainda há regras tagged — inspecione: iptables -S $CHAIN | grep awxlab" >&2
    exit 3
  fi
  echo "cleanup T1028 OK — nenhuma regra netops-awxlab-callback:*"
}

status() {
  echo "=== $CHAIN (filtro awxlab-callback) ==="
  iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-awxlab-callback" || echo "(nenhuma)"
}

dry_run() {
  echo "=== dry-run awx-lab-callback (NÃO aplica) ==="
  echo "chain=$CHAIN port=$PORT (TCP 3443)"
  echo "src=<LAB_NET_REDACTED> dst=<EDGE_NET_REDACTED>"
  echo "tags: $TAG_PERMITE | $TAG_NEGA"
  echo "recusas: publish 3443 no host; 0.0.0.0/0; persistência"
  echo "iptables -I $CHAIN -s <LAB_REDACTED> -d <EDGE_REDACTED> -p tcp --dport $PORT \\"
  echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
  echo "iptables -A $CHAIN -s <LAB_REDACTED> -d <EDGE_REDACTED> \\"
  echo "  -m comment --comment $TAG_NEGA -j DROP"
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=callback.81"
}

selftest() {
  [[ "$PORT" == "3443" ]] || { echo "selftest: porta default deve ser 3443" >&2; exit 1; }
  [[ "$TAG_PERMITE" == *callback* ]] || { echo "selftest: tag permite" >&2; exit 1; }
  echo "  OK  selftest callback PASS (iptables_touched=false)"
}

case "$acao" in
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  dry-run) dry_run ;;
  selftest) selftest ;;
  *)
    echo "uso: $0 apply|remove|status|dry-run|selftest" >&2
    exit 64
    ;;
esac
