#!/usr/bin/env bash
# SC-CML-IOSXE-W · Allowlist TEMPORÁRIA egress SSH /32 TCP 22 (.81 AWX → nó IOS-XE).
#
# Gate: SC-CML-IOSXE-W (F2 VLAN; ≠ SC-CML-IOSXE-R, ≠ SC-134, ≠ SC-FTG-R).
# Host: netops-e2e-lab (.81) — caminho executor AWX Lab → nó IOS-XE.
# Tags exclusivas: netops-cml-iosxe-w:* (sem colisão com netops-sc134* ou netops-cml-iosxe-r:*).
#
# NÃO persiste. NÃO 0.0.0.0/0. NÃO /24 amplo. NÃO imprime IP/host em stdout.
# Apply sob Autonomia de Laboratório: NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1 + sudo.
#
# Destino (somente /32 TCP 22), nesta ordem:
#   1) NETOPS_CML_IOSXE_DEST_HOST (IPv4 literal ou hostname exact — resolvido só em prepare/apply)
#   2) sessão /run/netops/cml-iosxe-w-81/ (prepare)
#
# Caminho .82→.81 AWX API (launch/callback) é controle **distinto** (T1282/T1278 / netops-sc134-awx:*).
# Este script cobre **somente** egress SSH do executor AWX na .81 para o nó.
#
# Uso:
#   bash sc-cml-iosxe-w-allowlist.sh selftest
#   bash sc-cml-iosxe-w-allowlist.sh dry-run
#   bash sc-cml-iosxe-w-allowlist.sh trap-plan
#   sudo NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1 bash sc-cml-iosxe-w-allowlist.sh prepare
#   sudo NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1 bash sc-cml-iosxe-w-allowlist.sh apply
#   sudo bash sc-cml-iosxe-w-allowlist.sh remove
#   bash sc-cml-iosxe-w-allowlist.sh status
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
acao="${1:-}"

VM=81
CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
CHAIN_HOST="${NETOPS_INPUT_CHAIN:-INPUT}"
EDGE="${NETOPS_EDGE_BRIDGE:-netops-edge0}"
PORT=22

TAG_PERMITE="${NETOPS_CML_IOSXE_W_TAG_PERMITE:-netops-cml-iosxe-w:permite-22}"
TAG_NEGA="${NETOPS_CML_IOSXE_W_TAG_NEGA:-netops-cml-iosxe-w:nega-outros}"
TAG_HOST="${NETOPS_CML_IOSXE_W_TAG_HOST:-netops-cml-iosxe-w:host-permite-22}"
TAG_HOST_NEGA="${NETOPS_CML_IOSXE_W_TAG_HOST_NEGA:-netops-cml-iosxe-w:host-nega-outros}"
SESSION_DIR="${NETOPS_CML_IOSXE_W_SESSION_DIR:-/run/netops/cml-iosxe-w-81}"
CIDR_FILE="$SESSION_DIR/cidr.min"
PORT_FILE="$SESSION_DIR/port"
HOST_FILE="$SESSION_DIR/host.exact"
KIND_FILE="$SESSION_DIR/dest.kind"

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
    [[ "$o" == "0" || "$o" =~ ^[1-9][0-9]*$ ]] || return 1
  done
  return 0
}

recusa_curinga_ou_amplo() {
  local h="$1"
  case "$h" in
    ""|"*"|"0.0.0.0"|"0.0.0.0/0"|"::/0"|"any"|"ANY") return 0 ;;
  esac
  [[ "$h" == */* ]] && return 0
  [[ "$h" == .* ]] && return 0
  return 1
}

resolver_hostname_ipv4() {
  local h="$1" ip=""
  ip="$(getent ahostsv4 "$h" 2>/dev/null | awk 'NR==1 {print $1; exit}')"
  if [[ -z "$ip" ]]; then
    ip="$(python3 -c '
import socket, sys
h = sys.argv[1]
try:
    print(socket.getaddrinfo(h, 22, socket.AF_INET, socket.SOCK_STREAM)[0][4][0])
except Exception:
    sys.exit(1)
' "$h" 2>/dev/null || true)"
  fi
  [[ -n "$ip" ]] || return 1
  eh_ipv4_literal "$ip" || return 1
  printf '%s' "$ip"
}

obter_host_exact() {
  if [[ -n "${NETOPS_CML_IOSXE_DEST_HOST:-}" ]]; then
    printf '%s' "$(printf '%s' "$NETOPS_CML_IOSXE_DEST_HOST" | tr -d '[:space:]')"
    return 0
  fi
  if [[ -f "$HOST_FILE" ]]; then
    tr -d '[:space:]' <"$HOST_FILE"
    return 0
  fi
  return 1
}

resolver_destino_cidr32() {
  local host exact ip kind=""
  host="$(obter_host_exact)" || die "destino ausente — defina NETOPS_CML_IOSXE_DEST_HOST ou rode prepare"
  recusa_curinga_ou_amplo "$host" && die "destino curinga/CIDR amplo recusado"
  if eh_ipv4_literal "$host"; then
    exact="$host"
    kind="ipv4_literal"
  else
    exact="$host"
    ip="$(resolver_hostname_ipv4 "$host")" || die "hostname não resolve para IPv4 (prepare offline se necessário)"
    kind="hostname_resolved"
  fi
  if [[ "$kind" == "hostname_resolved" ]]; then
    CIDR="${ip}/32"
    printf '%s' "$exact" >"$HOST_FILE"
  else
    CIDR="${exact}/32"
    printf '%s' "$exact" >"$HOST_FILE"
  fi
  printf '%s' "$kind" >"$KIND_FILE"
}

preparar() {
  if [[ "${NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: prepare recusado — defina NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1"
    exit 78
  fi
  requer_root
  mkdir -p "$SESSION_DIR"
  chmod 700 "$SESSION_DIR"
  resolver_destino_cidr32
  [[ "$CIDR" == */32 ]] || die "CIDR deve ser /32"
  printf '%s\n' "$CIDR" >"$CIDR_FILE"
  chmod 600 "$CIDR_FILE"
  printf '22\n' >"$PORT_FILE"
  chmod 600 "$PORT_FILE"
  echo "PREPARE_OK gate=SC-CML-IOSXE-W vm=.$VM cidr_suffix=/32 port=22 session=$SESSION_DIR dest=<REDACTED>"
}

ler_cidr_porta() {
  [[ -d "$SESSION_DIR" ]] || die "sessão ausente: $SESSION_DIR — rode prepare"
  [[ -f "$CIDR_FILE" ]] || die "falta $CIDR_FILE — rode prepare"
  [[ -f "$PORT_FILE" ]] || die "falta $PORT_FILE"
  CIDR="$(tr -d '[:space:]' <"$CIDR_FILE")"
  local port_sess
  port_sess="$(tr -d '[:space:]' <"$PORT_FILE")"
  [[ "$port_sess" == "22" ]] || die "porta de sessão deve ser 22"
  [[ "$CIDR" == */32 ]] || die "CIDR de sessão deve ser /32"
  [[ "$CIDR" != "0.0.0.0/0" && "$CIDR" != "::/0" ]] || die "curinga recusado"
  local ip="${CIDR%/*}"
  eh_ipv4_literal "$ip" || die "CIDR IPv4 inválido"
}

dry_run() {
  echo "=== dry-run netops-cml-iosxe-w (.81 AWX → nó SSH) (NÃO aplica) ==="
  echo "gate=SC-CML-IOSXE-W vm=.$VM papel=awx-iosxe-write-ssh"
  echo "port=$PORT (somente TCP 22 — recusa 443/80/Winbox/API como destino de mutação)"
  echo "cidr_suffix=/32 (recusa /24 172.20.85.0/24 como destino de regra)"
  echo "edge=$EDGE"
  echo "tags: $TAG_PERMITE | $TAG_NEGA | $TAG_HOST | $TAG_HOST_NEGA"
  echo "session_dir=$SESSION_DIR"
  echo "destino: <REDACTED>  (nunca IP em stdout)"
  echo "colisão netops-sc134*: nenhuma (prefixo distinto)"
  echo "colisão netops-cml-iosxe-r:*: nenhuma (prefixo distinto)"
  echo "recusas: CIDR!=/32 curinga 0.0.0.0/0 overlap SC-134 WRITE Forti autenticado"
  echo "nota: launch web .82→AWX API .81 usa netops-sc134-awx:* (T1282) — gate separado"
  echo
  echo "# DOCKER-USER (sanitizado):"
  echo "iptables -I $CHAIN <idx> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 -p tcp --dport 22 \\"
  echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
  echo "iptables -I $CHAIN <idx+1> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 \\"
  echo "  -m comment --comment $TAG_NEGA -j REJECT"
  echo
  echo "# INPUT edge (sanitizado):"
  echo "iptables -I $CHAIN_HOST <idx> -i $EDGE -d <CIDR_REDACTED>/32 -p tcp --dport 22 \\"
  echo "  -m comment --comment $TAG_HOST -j ACCEPT"
  echo "iptables -I $CHAIN_HOST <idx+1> -i $EDGE -d <CIDR_REDACTED>/32 \\"
  echo "  -m comment --comment $TAG_HOST_NEGA -j REJECT"
  echo
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=cml-iosxe-w.81"
}

trap_plan() {
  cat <<EOF
=== trap SC-CML-IOSXE-W (.81 AWX SSH egress) ===
1. (host .81) sudo bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh remove
2. bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh status  # tags netops-cml-iosxe-w:* = 0
3. Se launch usou T1282: sc134-awx-api-cross-vm.sh remove 81/82 (netops-sc134-awx:* — só se aplicado)
4. Se callback ativo: sc134-callback-cross-vm.sh remove (netops-sc134-cbx:* — só se aplicado)
5. Revogar sessão API escrita F2 · alias WRITE conforme runbook
6. Evidência: allowlist_status=removed · cleanup_confirmed=sim · sem IP
TRAP_PLAN_OK gate=SC-CML-IOSXE-W iptables_touched=false
EOF
}

regra_existe() {
  local comment="$1" chain="${2:-$CHAIN}"
  iptables -S "$chain" 2>/dev/null | grep -F -- "$comment" >/dev/null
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

aplicar() {
  if [[ "${NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply recusado — defina NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1"
    echo "(decisão PM nomeada + trap obrigatório; ≠ SC-CML-IOSXE-R)."
    echo "iptables_touched=false"
    exit 78
  fi
  requer_root
  if [[ ! -f "$CIDR_FILE" ]]; then
    ok "cidr.min ausente — executando prepare antes do apply"
    preparar
  else
    ler_cidr_porta
  fi
  iptables -L "$CHAIN" -n >/dev/null 2>&1 || die "chain $CHAIN inexistente — Docker/Compose AWX ativos?"

  if ! regra_existe "$TAG_PERMITE" "$CHAIN"; then
    local idx
    idx=$(posicao_antes_de "netops-isolation:sem-egress" "$CHAIN")
    iptables -I "$CHAIN" "$idx" -i "$EDGE" ! -o "$EDGE" -d "$CIDR" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_PERMITE" -j ACCEPT
    ok "DOCKER-USER $TAG_PERMITE inserida (pos=$idx)"
  else
    ok "$TAG_PERMITE já presente (idempotente)"
  fi

  if ! regra_existe "$TAG_NEGA" "$CHAIN"; then
    local line22
    line22=$(iptables -L "$CHAIN" --line-numbers -n \
      | awk -v t="$TAG_PERMITE" 'index($0,t){print $1; exit}')
    local idx_nega=$(( ${line22:-1} + 1 ))
    iptables -I "$CHAIN" "$idx_nega" -i "$EDGE" ! -o "$EDGE" -d "$CIDR" \
      -m comment --comment "$TAG_NEGA" -j REJECT --reject-with icmp-admin-prohibited
    ok "DOCKER-USER $TAG_NEGA inserida (pos=$idx_nega)"
  else
    ok "$TAG_NEGA já presente (idempotente)"
  fi

  if ! regra_existe "$TAG_HOST" "$CHAIN_HOST"; then
    local idxh
    idxh=$(posicao_antes_de "netops-isolation:host-sem-acesso" "$CHAIN_HOST")
    iptables -I "$CHAIN_HOST" "$idxh" -i "$EDGE" -d "$CIDR" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_HOST" -j ACCEPT
    ok "INPUT $TAG_HOST inserida (pos=$idxh)"
  else
    ok "$TAG_HOST já presente (idempotente)"
  fi

  if ! regra_existe "$TAG_HOST_NEGA" "$CHAIN_HOST"; then
    local lineh
    lineh=$(iptables -L "$CHAIN_HOST" --line-numbers -n \
      | awk -v t="$TAG_HOST" 'index($0,t){print $1; exit}')
    local idx_hnega=$(( ${lineh:-1} + 1 ))
    iptables -I "$CHAIN_HOST" "$idx_hnega" -i "$EDGE" -d "$CIDR" \
      -m comment --comment "$TAG_HOST_NEGA" -j REJECT --reject-with icmp-admin-prohibited
    ok "INPUT $TAG_HOST_NEGA inserida (pos=$idx_hnega)"
  else
    ok "$TAG_HOST_NEGA já presente (idempotente)"
  fi
  echo "APPLY_OK gate=SC-CML-IOSXE-W vm=.$VM iptables_touched=true layer=cml-iosxe-w.81"
}

remover_por_comment() {
  local comment="$1" chain="$2"
  local n=0
  while regra_existe "$comment" "$chain"; do
    local line
    line=$(iptables -L "$chain" --line-numbers -n \
      | awk -v t="$comment" 'index($0,t){print $1; exit}')
    [[ -n "$line" ]] || break
    iptables -D "$chain" "$line"
    n=$((n + 1))
    [[ "$n" -le 20 ]] || die "falha ao remover $comment"
  done
  ok "removidas $n regra(s) $comment em $chain"
}

remover() {
  requer_root
  remover_por_comment "$TAG_NEGA" "$CHAIN" || true
  remover_por_comment "$TAG_PERMITE" "$CHAIN" || true
  remover_por_comment "$TAG_HOST_NEGA" "$CHAIN_HOST" || true
  remover_por_comment "$TAG_HOST" "$CHAIN_HOST" || true
  if iptables -S "$CHAIN" 2>/dev/null | grep -Fq "netops-cml-iosxe-w:" \
    || iptables -S "$CHAIN_HOST" 2>/dev/null | grep -Fq "netops-cml-iosxe-w:"; then
    die "ainda há regras netops-cml-iosxe-w:* — inspecione iptables -S"
  fi
  rm -rf "$SESSION_DIR" 2>/dev/null || true
  ok "cleanup SC-CML-IOSXE-W OK — nenhuma regra netops-cml-iosxe-w:*"
  echo "REMOVE_OK iptables_touched=true"
}

status() {
  echo "=== netops-cml-iosxe-w (.81 sanitizado) ==="
  local c
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-cml-iosxe-w:" || true)
  echo "DOCKER-USER tags: $c"
  c=$(iptables -S "$CHAIN_HOST" 2>/dev/null | grep -cF "netops-cml-iosxe-w:" || true)
  echo "INPUT tags: $c"
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-sc134" || true)
  echo "DOCKER-USER netops-sc134* (referência): $c"
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-cml-iosxe-r:" || true)
  echo "DOCKER-USER netops-cml-iosxe-r:* (referência): $c"
  iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-cml-iosxe-w:" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
  iptables -S "$CHAIN_HOST" 2>/dev/null | grep -F "netops-cml-iosxe-w:" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
  if [[ -d "$SESSION_DIR" ]]; then
    echo "session_dir=present (metadados locais — sem IP em stdout)"
  else
    echo "session_dir=absent"
  fi
}

selftest() {
  [[ "$PORT" == "22" ]] || die "selftest: porta deve ser 22"
  [[ "$VM" == "81" ]] || die "selftest: vm deve ser 81"
  [[ "$TAG_PERMITE" == netops-cml-iosxe-w:* ]] || die "selftest: tag permite"
  [[ "$TAG_NEGA" == netops-cml-iosxe-w:* ]] || die "selftest: tag nega"
  [[ "$TAG_HOST" == netops-cml-iosxe-w:* ]] || die "selftest: tag host"
  [[ "$TAG_HOST_NEGA" == netops-cml-iosxe-w:* ]] || die "selftest: tag host nega"
  case "$TAG_PERMITE" in *sc134*|*iosxe-r*) die "selftest: colisão prefixo" ;; esac
  echo "  OK  selftest SC-CML-IOSXE-W PASS (iptables_touched=false)"
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  trap-plan) trap_plan ;;
  prepare) preparar ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  *)
    echo "uso: $0 selftest|dry-run|trap-plan|prepare|apply|remove|status" >&2
    exit 64
    ;;
esac
