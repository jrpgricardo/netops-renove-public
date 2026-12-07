#!/usr/bin/env bash
# T1282 · Launch AWX API cross-VM: web (.82) → AWX Lab API loopback (.81:18500).
#
# Inverte o sentido do callback T1278 (.81→.82:3443). NÃO publica 3443.
# NÃO bind AWX em 0.0.0.0 — publish Compose permanece 127.0.0.1:18500 na .81.
# Underlay /32 tagged + cleanup obrigatório. Sem RB5009.
#
# Camadas:
#   vm=82  DOCKER-USER  egress edge → dst=.81/32 dport=18500 (+ nega resto /32)
#   vm=81  nat PREROUTING DNAT src=.82/32 dst=.81/32 dport=18500 → 127.0.0.1:18500
#          INPUT ACCEPT src=.82/32 dst=127.0.0.1 dport=18500 (+ nega outros)
#
# Uso:
#   bash sc134-awx-api-cross-vm.sh selftest
#   bash sc134-awx-api-cross-vm.sh dry-run 82|81
#   sudo NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 bash sc134-awx-api-cross-vm.sh apply 82|81
#   sudo bash sc134-awx-api-cross-vm.sh remove 82|81
#   sudo bash sc134-awx-api-cross-vm.sh status 82|81
set -euo pipefail

CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
CHAIN_HOST="${NETOPS_INPUT_CHAIN:-INPUT}"
EDGE="${NETOPS_EDGE_BRIDGE:-netops-edge0}"
PORT="${NETOPS_AWX_LAB_API_PUBLISHED_PORT:-18500}"

# Underlay lab (docs/runbooks/topologia-vms-netops.md). Sobrescrevível.
SRC_IP="${NETOPS_DEV_A_UNDERLAY_IP:-10.0.2.82}"
DST_IP="${NETOPS_E2E_UNDERLAY_IP:-10.0.2.81}"

TAG_DNAT="${NETOPS_SC134_AWX_TAG_DNAT:-netops-sc134-awx:dnat}"
TAG_PERMITE="${NETOPS_SC134_AWX_TAG_PERMITE:-netops-sc134-awx:permite}"
TAG_NEGA="${NETOPS_SC134_AWX_TAG_NEGA:-netops-sc134-awx:nega}"

acao="${1:-}"
vm="${2:-}"

die() { echo "ERRO: $*" >&2; exit 1; }
ok() { echo "  OK  $*"; }

requer_root() {
  [[ "${EUID}" -eq 0 ]] || die "precisa de root (sudo)"
}

eh_ipv4_literal() {
  local h="$1"
  [[ "$h" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  local a="${BASH_REMATCH[1]}" b="${BASH_REMATCH[2]}" c="${BASH_REMATCH[3]}" d="${BASH_REMATCH[4]}"
  for o in "$a" "$b" "$c" "$d"; do
    [[ "$o" -ge 0 && "$o" -le 255 ]] || return 1
  done
  return 0
}

recusa_curinga() {
  local h="$1"
  case "$h" in
    ""|"*"|"0.0.0.0"|"0.0.0.0/0"|"::/0"|"any"|"ANY") return 0 ;;
  esac
  [[ "$h" == */* ]] && return 0
  return 1
}

normalizar_vm() {
  case "$1" in
    82|.82|dev-a|lab-a) echo 82 ;;
    81|.81|e2e|netops-e2e-lab) echo 81 ;;
    *) return 1 ;;
  esac
}

validar_ips() {
  eh_ipv4_literal "$SRC_IP" || die "NETOPS_DEV_A_UNDERLAY_IP inválido"
  eh_ipv4_literal "$DST_IP" || die "NETOPS_E2E_UNDERLAY_IP inválido"
  recusa_curinga "$SRC_IP" && die "origem curinga recusada"
  recusa_curinga "$DST_IP" && die "destino curinga recusado"
  [[ "$SRC_IP" != "$DST_IP" ]] || die "origem e destino underlay iguais"
  [[ "$PORT" == "18500" ]] || die "porta deve ser 18500 (AWX API loopback publish)"
}

validar_tags() {
  [[ "$TAG_PERMITE" == *awx* ]] || die "tag permite deve conter awx"
  [[ "$TAG_DNAT" == *awx* ]] || die "tag dnat deve conter awx"
  [[ "$TAG_NEGA" == *awx* ]] || die "tag nega deve conter awx"
  [[ "$TAG_PERMITE" != *cbx* ]] || die "tag awx distinta de cbx"
}

regra_filtro_existe() {
  local comment="$1" chain="${2:-$CHAIN}"
  iptables -S "$chain" 2>/dev/null | grep -F -- "$comment" >/dev/null
}

regra_nat_existe() {
  local comment="$1"
  iptables -t nat -S PREROUTING 2>/dev/null | grep -F -- "$comment" >/dev/null
}

posicao_antes_de() {
  local marker_comment="$1" chain="$2"
  local line
  line=$(iptables -L "$chain" --line-numbers -n 2>/dev/null \
    | awk -v t="$marker_comment" 'index($0,t){print $1; exit}')
  if [[ -n "${line:-}" ]]; then
    echo "$line"
  else
    echo "1"
  fi
}

recusa_publish_inseguro_81() {
  if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:'"$PORT"'|\[::\]:'"$PORT"''; then
    die "AWX API publicada em 0.0.0.0:$PORT — recusa (Compose deve ser 127.0.0.1)"
  fi
  if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:3443|\[::\]:3443'; then
    die "3443 publicado em 0.0.0.0 — recusa"
  fi
}

recusa_publish_3443_82() {
  if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:3443|\[::\]:3443'; then
    die "3443 publicado em 0.0.0.0 no .82 — recusa"
  fi
}

selftest() {
  validar_ips
  validar_tags
  normalizar_vm 82 >/dev/null
  normalizar_vm 81 >/dev/null
  echo "  OK  selftest awx-api-cross-vm PASS (iptables_touched=false)"
  echo "SELFTEST_OK layer=awx-api.cross-vm modes=82,81"
}

dry_run() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 dry-run 82|81"
  validar_ips
  validar_tags
  echo "=== dry-run sc134-awx-api-cross-vm vm=.$n (NÃO aplica) ==="
  echo "chain_filter=$CHAIN chain_host=$CHAIN_HOST chain_nat=PREROUTING port=$PORT edge=$EDGE"
  case "$n" in
    82)
      echo "papel=web_egress_underlay_awx_api"
      echo "src_containers=<EDGE_REDACTED> dst=<E2E_UNDERLAY_REDACTED>/32:18500"
      echo "tags: $TAG_PERMITE | $TAG_NEGA"
      echo "recusas: tunnel SSH ad-hoc; 0.0.0.0/0; publish 3443; bind AWX wildcard"
      echo "iptables -I $CHAIN -i $EDGE ! -o $EDGE -d <DST>/32 -p tcp --dport $PORT \\"
      echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
      echo "iptables -I $CHAIN -i $EDGE ! -o $EDGE -d <DST>/32 \\"
      echo "  -m comment --comment $TAG_NEGA -j REJECT"
      ;;
    81)
      echo "papel=dnat_underlay_to_loopback_awx"
      echo "src=<DEV_A_UNDERLAY_REDACTED>/32 dst_host=<E2E_UNDERLAY_REDACTED>/32 dport=$PORT"
      echo "target=127.0.0.1:$PORT (Compose loopback only)"
      echo "tags: $TAG_DNAT | $TAG_PERMITE | $TAG_NEGA"
      echo "recusas: bind 0.0.0.0:$PORT; publish 3443; CIDR amplo"
      echo "iptables -t nat -A PREROUTING -s <SRC>/32 -d <DST>/32 -p tcp --dport $PORT \\"
      echo "  -m comment --comment $TAG_DNAT -j DNAT --to-destination 127.0.0.1:$PORT"
      echo "iptables -I $CHAIN_HOST -s <SRC>/32 -d 127.0.0.1 -p tcp --dport $PORT \\"
      echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
      echo "iptables -A $CHAIN_HOST -d <DST>/32 -p tcp --dport $PORT \\"
      echo "  -m comment --comment $TAG_NEGA -j DROP"
      ;;
  esac
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=awx-api.$n"
}

aplicar_82() {
  requer_root
  validar_ips
  validar_tags
  recusa_publish_3443_82
  iptables -L "$CHAIN" -n >/dev/null 2>&1 || die "chain $CHAIN inexistente — Docker/Compose ativos?"

  local cidr="${DST_IP}/32"
  if ! regra_filtro_existe "$TAG_PERMITE" "$CHAIN"; then
    local idx
    idx=$(posicao_antes_de "netops-isolation:sem-egress" "$CHAIN")
    iptables -I "$CHAIN" "$idx" -i "$EDGE" ! -o "$EDGE" -d "$cidr" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_PERMITE" -j ACCEPT
    echo "aplicada: $TAG_PERMITE (pos=$idx)"
  else
    echo "já presente: $TAG_PERMITE"
  fi

  if ! regra_filtro_existe "$TAG_NEGA" "$CHAIN"; then
    local line_ok
    line_ok=$(iptables -L "$CHAIN" --line-numbers -n \
      | awk -v t="$TAG_PERMITE" 'index($0,t){print $1; exit}')
    local idx_nega=$(( ${line_ok:-1} + 1 ))
    iptables -I "$CHAIN" "$idx_nega" -i "$EDGE" ! -o "$EDGE" -d "$cidr" \
      -m comment --comment "$TAG_NEGA" -j REJECT --reject-with icmp-admin-prohibited
    echo "aplicada: $TAG_NEGA (pos=$idx_nega)"
  else
    echo "já presente: $TAG_NEGA"
  fi

  echo "APPLY_OK layer=awx-api.82 iptables_touched=true publish_3443=false awx_bind_wildcard=false"
}

aplicar_81() {
  requer_root
  validar_ips
  validar_tags
  recusa_publish_inseguro_81

  # DNAT externo → 127.0.0.1 exige route_localnet (senão timeout). Trap restaura.
  local rl_all rl_def
  rl_all="$(sysctl -n net.ipv4.conf.all.route_localnet 2>/dev/null || echo 0)"
  rl_def="$(sysctl -n net.ipv4.conf.default.route_localnet 2>/dev/null || echo 0)"
  mkdir -p /run/netops-sc134-awx
  printf '%s\n%s\n' "$rl_all" "$rl_def" > /run/netops-sc134-awx/route_localnet.prev
  sysctl -w net.ipv4.conf.all.route_localnet=1 >/dev/null
  sysctl -w net.ipv4.conf.default.route_localnet=1 >/dev/null
  echo "route_localnet=1 (prev all=$rl_all default=$rl_def)"

  if ! regra_nat_existe "$TAG_DNAT"; then
    iptables -t nat -A PREROUTING -s "${SRC_IP}/32" -d "${DST_IP}/32" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_DNAT" -j DNAT --to-destination "127.0.0.1:${PORT}"
    echo "aplicada: $TAG_DNAT"
  else
    echo "já presente: $TAG_DNAT"
  fi

  if ! regra_filtro_existe "$TAG_PERMITE" "$CHAIN_HOST"; then
    local idxh
    idxh=$(posicao_antes_de "netops-isolation:host-sem-acesso" "$CHAIN_HOST")
    iptables -I "$CHAIN_HOST" "$idxh" -s "${SRC_IP}/32" -d 127.0.0.1 -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_PERMITE" -j ACCEPT
    echo "aplicada: $TAG_PERMITE (INPUT pos=$idxh)"
  else
    echo "já presente: $TAG_PERMITE"
  fi

  if ! regra_filtro_existe "$TAG_NEGA" "$CHAIN_HOST"; then
    iptables -A "$CHAIN_HOST" -d "${DST_IP}/32" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_NEGA" -j DROP
    echo "aplicada: $TAG_NEGA"
  else
    echo "já presente: $TAG_NEGA"
  fi

  echo "APPLY_OK layer=awx-api.81 iptables_touched=true awx_loopback_only=true"
}

aplicar() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 apply 82|81"
  if [[ "${NETOPS_SC134_AWX_API_CROSS_VM_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply awx-api cross-VM — defina NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 (lab + trap)."
    echo "iptables_touched=false"
    exit 78
  fi
  case "$n" in
    82) aplicar_82 ;;
    81) aplicar_81 ;;
  esac
}

remover_nat_por_comment() {
  local comment="$1" n=0
  while regra_nat_existe "$comment"; do
    local line
    line="$(iptables -t nat -S PREROUTING | grep -F -- "$comment" | head -1)"
    [[ -n "$line" ]] || break
    # shellcheck disable=SC2086
    eval "iptables -t nat ${line/-A/-D}" || true
    n=$((n + 1))
    [[ "$n" -gt 20 ]] && die "falha ao remover nat $comment"
  done
  echo "removida(s) nat: $comment (passagens=$n)"
}

remover_filtro_por_comment() {
  local comment="$1" chain="${2:-$CHAIN}" n=0
  while regra_filtro_existe "$comment" "$chain"; do
    local line
    line="$(iptables -S "$chain" | grep -F -- "$comment" | head -1)"
    [[ -n "$line" ]] || break
    # shellcheck disable=SC2086
    eval "iptables ${line/-A/-D}" || \
      eval "iptables ${line/-I/-D}" || true
    n=$((n + 1))
    [[ "$n" -gt 20 ]] && die "falha ao remover filtro $comment"
  done
  echo "removida(s) filter/$chain: $comment (passagens=$n)"
}

remover_82() {
  requer_root
  remover_filtro_por_comment "$TAG_PERMITE" "$CHAIN" || true
  remover_filtro_por_comment "$TAG_NEGA" "$CHAIN" || true
  if regra_filtro_existe "$TAG_PERMITE" "$CHAIN" || regra_filtro_existe "$TAG_NEGA" "$CHAIN"; then
    echo "ainda há regras tagged awx no $CHAIN — inspecione: iptables -S $CHAIN | grep sc134-awx" >&2
    exit 3
  fi
  echo "REMOVE_OK layer=awx-api.82 iptables_touched=true"
}

remover_81() {
  requer_root
  remover_filtro_por_comment "$TAG_PERMITE" "$CHAIN_HOST" || true
  remover_filtro_por_comment "$TAG_NEGA" "$CHAIN_HOST" || true
  remover_nat_por_comment "$TAG_DNAT" || true
  if [[ -f /run/netops-sc134-awx/route_localnet.prev ]]; then
    local prev_all prev_def
    prev_all="$(sed -n '1p' /run/netops-sc134-awx/route_localnet.prev)"
    prev_def="$(sed -n '2p' /run/netops-sc134-awx/route_localnet.prev)"
    sysctl -w "net.ipv4.conf.all.route_localnet=${prev_all:-0}" >/dev/null || true
    sysctl -w "net.ipv4.conf.default.route_localnet=${prev_def:-0}" >/dev/null || true
    rm -f /run/netops-sc134-awx/route_localnet.prev
    echo "route_localnet restaurado (all=${prev_all:-0} default=${prev_def:-0})"
  fi
  if regra_filtro_existe "$TAG_PERMITE" "$CHAIN_HOST" || regra_filtro_existe "$TAG_NEGA" "$CHAIN_HOST" \
    || regra_nat_existe "$TAG_DNAT"; then
    echo "ainda há regras tagged awx — inspecione filter/nat | grep sc134-awx" >&2
    exit 3
  fi
  echo "REMOVE_OK layer=awx-api.81 iptables_touched=true"
}

remover() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 remove 82|81"
  case "$n" in
    82) remover_82 ;;
    81) remover_81 ;;
  esac
}

status() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 status 82|81"
  case "$n" in
    82)
      echo "=== filter $CHAIN (sc134-awx vm=.82) ==="
      iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-sc134-awx" || echo "(nenhuma)"
      echo "=== publish check (.82) ==="
      if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:3443|\[::\]:3443'; then
        echo "LISTEN_3443=wildcard (INESPERADO)"
      else
        echo "LISTEN_3443=absent_or_loopback_only (ok)"
      fi
      ;;
    81)
      echo "=== filter $CHAIN_HOST (sc134-awx vm=.81) ==="
      iptables -S "$CHAIN_HOST" 2>/dev/null | grep -F "netops-sc134-awx" || echo "(nenhuma)"
      echo "=== nat PREROUTING (sc134-awx vm=.81) ==="
      iptables -t nat -S PREROUTING 2>/dev/null | grep -F "netops-sc134-awx" || echo "(nenhuma)"
      echo "=== AWX publish check (.81) ==="
      if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:'"$PORT"'|\[::\]:'"$PORT"''; then
        echo "LISTEN_${PORT}=wildcard (INESPERADO)"
      elif ss -ltn 2>/dev/null | grep -qE '127\.0\.0\.1:'"$PORT"''; then
        echo "LISTEN_${PORT}=127.0.0.1_only (ok)"
      else
        echo "LISTEN_${PORT}=absent (awx-lab down?)"
      fi
      ;;
  esac
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  *)
    echo "uso: $0 selftest|dry-run 82|81|apply|remove|status" >&2
    exit 64
    ;;
esac
