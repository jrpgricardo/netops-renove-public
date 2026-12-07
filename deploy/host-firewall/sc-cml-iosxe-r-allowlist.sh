#!/usr/bin/env bash
# SC-CML-IOSXE-R · Allowlist TEMPORÁRIA egress SSH /32 TCP 22 (.82 → nó IOS-XE).
#
# Gate: SC-CML-IOSXE-R (≠ SC-CML-R controller-only, ≠ SC-134, ≠ SC-FTG-R).
# Host: lab-a (.82) — worker/container egress + INPUT edge.
# Tags exclusivas: netops-cml-iosxe-r:* (sem colisão com netops-sc134*).
#
# NÃO persiste. NÃO 0.0.0.0/0. NÃO /24 amplo. NÃO imprime IP/host em stdout.
# Apply sob Autonomia de Laboratório: NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1 + sudo.
#
# Destino (somente /32 TCP 22), nesta ordem:
#   1) NETOPS_CML_IOSXE_DEST_HOST (IPv4 literal ou hostname exact — resolvido só em prepare/apply)
#   2) sessão /run/netops/cml-iosxe-r-82/ (prepare)
#   3) DEVICE_INSTALLATION_ALLOWLIST no .env Compose (primeiro host, mesma regra ADR-0020)
#
# Camada app (Compose): DEVICE_INSTALLATION_ALLOWLIST=<host-exact> + recreate web/worker
# é independente deste script — ambas exigidas para validate autenticado (ADR-0020 L1+L2).
#
# Uso:
#   bash sc-cml-iosxe-r-allowlist.sh selftest
#   bash sc-cml-iosxe-r-allowlist.sh dry-run
#   sudo NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1 bash sc-cml-iosxe-r-allowlist.sh prepare
#   sudo NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1 bash sc-cml-iosxe-r-allowlist.sh apply
#   sudo bash sc-cml-iosxe-r-allowlist.sh remove
#   bash sc-cml-iosxe-r-allowlist.sh status
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
acao="${1:-}"

CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
CHAIN_HOST="${NETOPS_INPUT_CHAIN:-INPUT}"
EDGE="${NETOPS_EDGE_BRIDGE:-netops-edge0}"
PORT=22
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$(cd "$ROOT/../compose" && pwd)}"
ENV_FILE="${NETOPS_ENV_FILE:-$COMPOSE_DIR/.env}"

TAG_PERMITE="${NETOPS_CML_IOSXE_TAG_PERMITE:-netops-cml-iosxe-r:permite-22}"
TAG_NEGA="${NETOPS_CML_IOSXE_TAG_NEGA:-netops-cml-iosxe-r:nega-outros}"
TAG_HOST="${NETOPS_CML_IOSXE_TAG_HOST:-netops-cml-iosxe-r:host-permite-22}"
TAG_HOST_NEGA="${NETOPS_CML_IOSXE_TAG_HOST_NEGA:-netops-cml-iosxe-r:host-nega-outros}"
SESSION_DIR="${NETOPS_CML_IOSXE_SESSION_DIR:-/run/netops/cml-iosxe-r-82}"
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
  local from_env="" from_file=""
  if [[ -n "${NETOPS_CML_IOSXE_DEST_HOST:-}" ]]; then
    printf '%s' "$(printf '%s' "$NETOPS_CML_IOSXE_DEST_HOST" | tr -d '[:space:]')"
    return 0
  fi
  if [[ -f "$ENV_FILE" ]]; then
    from_file="$(grep -E '^DEVICE_INSTALLATION_ALLOWLIST=' "$ENV_FILE" 2>/dev/null | head -1 \
      | cut -d= -f2- | tr -d '[:space:]' | cut -d, -f1)"
  fi
  if [[ -n "$from_file" ]]; then
    printf '%s' "$from_file"
    return 0
  fi
  return 1
}

resolver_destino_cidr32() {
  local host exact ip kind=""
  host="$(obter_host_exact)" || die "destino ausente — defina NETOPS_CML_IOSXE_DEST_HOST, prepare ou DEVICE_INSTALLATION_ALLOWLIST"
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
  if [[ "${NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: prepare recusado — defina NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1"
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
  echo "PREPARE_OK gate=SC-CML-IOSXE-R cidr_suffix=/32 port=22 session=$SESSION_DIR dest=<REDACTED>"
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
  echo "=== dry-run netops-cml-iosxe-r (.82 → nó SSH) (NÃO aplica) ==="
  echo "gate=SC-CML-IOSXE-R vm=.82 papel=worker-iosxe-ro-validate"
  echo "port=$PORT (somente TCP 22 — recusa 443/80/Winbox/API)"
  echo "cidr_suffix=/32 (recusa /24 172.20.85.0/24 como destino de regra)"
  echo "edge=$EDGE"
  echo "tags: $TAG_PERMITE | $TAG_NEGA | $TAG_HOST | $TAG_HOST_NEGA"
  echo "session_dir=$SESSION_DIR"
  echo "destino: <REDACTED>  (nunca IP em stdout)"
  echo "colisão netops-sc134*: nenhuma (prefixo distinto)"
  echo "recusas: CIDR!=/32 curinga 0.0.0.0/0 overlap SC-134 WRITE Forti autenticado"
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
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=cml-iosxe-r.82"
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
  if [[ "${NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply recusado — defina NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY=1"
    echo "(decisão PM nomeada + trap obrigatório; ≠ SC-134)."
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
  iptables -L "$CHAIN" -n >/dev/null 2>&1 || die "chain $CHAIN inexistente — Docker/Compose ativos?"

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
  echo "APPLY_OK gate=SC-CML-IOSXE-R iptables_touched=true layer=cml-iosxe-r.82"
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
  if iptables -S "$CHAIN" 2>/dev/null | grep -Fq "netops-cml-iosxe-r:" \
    || iptables -S "$CHAIN_HOST" 2>/dev/null | grep -Fq "netops-cml-iosxe-r:"; then
    die "ainda há regras netops-cml-iosxe-r:* — inspecione iptables -S"
  fi
  rm -rf "$SESSION_DIR" 2>/dev/null || true
  ok "cleanup SC-CML-IOSXE-R OK — nenhuma regra netops-cml-iosxe-r:*"
  echo "REMOVE_OK iptables_touched=true"
}

status() {
  echo "=== netops-cml-iosxe-r (.82 sanitizado) ==="
  local c
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-cml-iosxe-r:" || true)
  echo "DOCKER-USER tags: $c"
  c=$(iptables -S "$CHAIN_HOST" 2>/dev/null | grep -cF "netops-cml-iosxe-r:" || true)
  echo "INPUT tags: $c"
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-sc134" || true)
  echo "DOCKER-USER netops-sc134* (referência): $c"
  iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-cml-iosxe-r:" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
  iptables -S "$CHAIN_HOST" 2>/dev/null | grep -F "netops-cml-iosxe-r:" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
  if [[ -d "$SESSION_DIR" ]]; then
    echo "session_dir=present (metadados locais — sem IP em stdout)"
  else
    echo "session_dir=absent"
  fi
}

selftest() {
  [[ "$PORT" == "22" ]] || die "selftest: porta deve ser 22"
  [[ "$TAG_PERMITE" == netops-cml-iosxe-r:* ]] || die "selftest: tag permite"
  [[ "$TAG_NEGA" == netops-cml-iosxe-r:* ]] || die "selftest: tag nega"
  case "$TAG_PERMITE" in *sc134*) die "selftest: colisão sc134" ;; esac
  echo "  OK  selftest SC-CML-IOSXE-R PASS (iptables_touched=false)"
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  prepare) preparar ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  *)
    echo "uso: $0 selftest|dry-run|prepare|apply|remove|status" >&2
    exit 64
    ;;
esac
