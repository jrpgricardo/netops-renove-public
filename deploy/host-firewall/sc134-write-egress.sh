#!/usr/bin/env bash
# SC-134 escrita · Allowlist TEMPORÁRIA de egress HTTPS /32 TCP 443 (T1272).
#
# Camadas (independentes; uma VM só = inválido):
#   vm=82  lab-a  worker RO / pré-pós  tags netops-sc134-w:82-*
#   vm=81  netops-e2e-lab AWX WRITE           tags netops-sc134-w:81-*
#
# NÃO persiste. NÃO 0.0.0.0/0. NÃO publica portas. NÃO imprime IP/host.
# Apply sob Autonomia de Laboratório: NETOPS_SC134_ALLOWLIST_APPLY=1 + sudo.
#
# Destino (só /32 TCP 443), nesta ordem:
#   1) NETOPS_SC134_DEST_HOST (IPv4 literal ou hostname exact)
#   2) sessão /run/netops/sc134-w-<vm>/ (prepare)
#   3) DEVICE_INSTALLATION_ALLOWLIST / authorized_destination (mesmo padrão SC-134-R)
#
# Uso:
#   bash sc134-write-egress.sh selftest
#   bash sc134-write-egress.sh dry-run 82|81
#   sudo NETOPS_SC134_ALLOWLIST_APPLY=1 bash sc134-write-egress.sh prepare 82|81
#   sudo NETOPS_SC134_ALLOWLIST_APPLY=1 bash sc134-write-egress.sh apply 82|81
#   sudo bash sc134-write-egress.sh remove 82|81
#   sudo bash sc134-write-egress.sh status 82|81
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
acao="${1:-}"
vm="${2:-}"

CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
CHAIN_HOST="${NETOPS_INPUT_CHAIN:-INPUT}"
EDGE="${NETOPS_EDGE_BRIDGE:-netops-edge0}"
PORT=443
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$(cd "$ROOT/../compose" && pwd)}"
ENV_FILE="${NETOPS_ENV_FILE:-$COMPOSE_DIR/.env}"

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

normalizar_vm() {
  case "$1" in
    82|.82|dev-a|lab-a) echo 82 ;;
    81|.81|e2e|netops-e2e-lab) echo 81 ;;
    *) return 1 ;;
  esac
}

tags_para() {
  local n="$1"
  TAG_PERMITE="netops-sc134-w:${n}-permite-443"
  TAG_NEGA="netops-sc134-w:${n}-nega-outros"
  TAG_HOST="netops-sc134-w:${n}-host-permite-443"
  TAG_HOST_NEGA="netops-sc134-w:${n}-host-nega-outros"
  SESSION_DIR="${NETOPS_SC134_SESSION_DIR:-/run/netops/sc134-w-${n}}"
  PORT_FILE="$SESSION_DIR/port"
  CIDR_FILE="$SESSION_DIR/cidr.min"
  HOST_FILE="$SESSION_DIR/host.exact"
  KIND_FILE="$SESSION_DIR/dest.kind"
}

papel_vm() {
  case "$1" in
    82) echo "worker-ro-pre-post GET" ;;
    81) echo "awx-write HTTPS" ;;
  esac
}

resolver_hostname_ipv4() {
  local h="$1" ip=""
  ip="$(getent ahostsv4 "$h" 2>/dev/null | awk 'NR==1 {print $1; exit}')"
  if [[ -z "$ip" ]]; then
    ip="$(python3 -c '
import socket, sys
h = sys.argv[1]
try:
    print(socket.getaddrinfo(h, 443, socket.AF_INET, socket.SOCK_STREAM)[0][4][0])
except Exception:
    sys.exit(1)
' "$h" 2>/dev/null || true)"
  fi
  [[ -n "$ip" ]] || return 1
  eh_ipv4_literal "$ip" || return 1
  printf '%s' "$ip"
}

obter_host_exact() {
  local from_env="" from_db="" from_sc134=""
  if [[ -n "${NETOPS_SC134_DEST_HOST:-}" ]]; then
    printf '%s' "$(printf '%s' "$NETOPS_SC134_DEST_HOST" | tr -d '[:space:]')"
    return 0
  fi
  if [[ -f "$ENV_FILE" ]]; then
    from_env="$(grep -E '^DEVICE_INSTALLATION_ALLOWLIST=' "$ENV_FILE" | head -1 \
      | cut -d= -f2- | tr -d '[:space:]' | cut -d, -f1)"
  fi
  if [[ -n "$from_env" ]]; then
    printf '%s' "$from_env"
    return 0
  fi
  # Reuso da sessão RO se ainda houver host.exact (sem eco)
  if [[ -f /run/netops/sc134r-ro/host.exact ]]; then
    from_sc134="$(tr -d '[:space:]' </run/netops/sc134r-ro/host.exact)"
    if [[ -n "$from_sc134" ]]; then
      printf '%s' "$from_sc134"
      return 0
    fi
  fi
  if command -v docker >/dev/null && [[ -f "$COMPOSE_DIR/docker-compose.yml" ]]; then
    from_db="$(
      docker compose -f "$COMPOSE_DIR/docker-compose.yml" exec -T postgres \
        psql -U netops_admin -d netops -tAc \
        "SELECT value FROM authorized_destination WHERE kind = 'host' ORDER BY priority DESC, created_at DESC LIMIT 1;" \
        2>/dev/null | tr -d '[:space:]'
    )"
  fi
  [[ -n "$from_db" ]] || die "sem NETOPS_SC134_DEST_HOST / DEVICE_INSTALLATION_ALLOWLIST / authorized_destination.host"
  printf '%s' "$from_db"
}

selftest() {
  eh_ipv4_literal "192.0.2.10" || die "selftest: 192.0.2.10 deveria ser IPv4"
  eh_ipv4_literal "rb5009lab01" && die "selftest: hostname não é IPv4"
  eh_ipv4_literal "192.0.2.10/32" && die "selftest: CIDR não é literal"
  recusa_curinga_ou_amplo "0.0.0.0/0" || die "selftest: curinga"
  recusa_curinga_ou_amplo "10.0.0.0/8" || die "selftest: CIDR amplo"
  recusa_curinga_ou_amplo "192.0.2.10" && die "selftest: literal não é curinga"
  local n
  n="$(normalizar_vm 82)" && [[ "$n" == "82" ]] || die "selftest: vm 82"
  n="$(normalizar_vm 81)" && [[ "$n" == "81" ]] || die "selftest: vm 81"
  normalizar_vm 80 && die "selftest: .80 deveria recusar"
  ok "selftest classificador PASS (iptables_touched=false)"
}

preparar() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 prepare 82|81"
  requer_root
  tags_para "$n"
  mkdir -p "$SESSION_DIR"
  chmod 700 "$SESSION_DIR"

  local host kind cidr
  host="$(obter_host_exact)"
  [[ -n "$host" ]] || die "host exact vazio"
  if recusa_curinga_ou_amplo "$host"; then
    die "destino curinga/CIDR/sufixo recusado (somente host exact ou IPv4 literal)"
  fi

  printf '%s\n' "$host" >"$HOST_FILE"
  chmod 600 "$HOST_FILE"
  printf '%s\n' "$PORT" >"$PORT_FILE"
  chmod 600 "$PORT_FILE"

  if eh_ipv4_literal "$host"; then
    kind="ipv4_literal"
    cidr="${host}/32"
    ok "destino classificado como IPv4 literal → /32 sem DNS"
  else
    kind="hostname"
    local ip
    ip="$(resolver_hostname_ipv4 "$host")" \
      || die "hostname sem resolução DNS IPv4 — falha fechada (sem apply)"
    cidr="${ip}/32"
    printf '%s\n' "$ip" >"$SESSION_DIR/ip.resolved"
    chmod 600 "$SESSION_DIR/ip.resolved"
    ok "destino classificado como hostname → /32 via DNS"
  fi

  [[ "$cidr" == */32 ]] || die "somente /32 permitido"
  local ip_only="${cidr%/*}"
  eh_ipv4_literal "$ip_only" || die "IP derivado inválido"
  case "$ip_only" in
    0.0.0.0|255.255.255.255) die "endereço reservado recusado" ;;
  esac

  printf '%s\n' "$cidr" >"$CIDR_FILE"
  chmod 600 "$CIDR_FILE"
  printf '%s\n' "$kind" >"$KIND_FILE"
  chmod 600 "$KIND_FILE"
  echo "PREPARE_OK vm=.$n kind=$kind cidr_suffix=/32 port=443 session=$SESSION_DIR"
}

ler_cidr_porta() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 <acao> 82|81"
  tags_para "$n"
  [[ -d "$SESSION_DIR" ]] || die "sessão ausente: $SESSION_DIR — rode prepare"
  [[ -f "$CIDR_FILE" ]] || die "falta $CIDR_FILE — rode prepare"
  [[ -f "$PORT_FILE" ]] || die "falta $PORT_FILE"
  CIDR="$(tr -d '[:space:]' <"$CIDR_FILE")"
  PORT_SESS="$(tr -d '[:space:]' <"$PORT_FILE")"
  [[ "$PORT_SESS" == "443" ]] || die "porta de sessão deve ser 443"
  [[ "$CIDR" == */32 ]] || die "CIDR de sessão deve ser /32"
  [[ "$CIDR" != "0.0.0.0/0" && "$CIDR" != "::/0" ]] || die "curinga recusado"
  local ip="${CIDR%/*}"
  eh_ipv4_literal "$ip" || die "CIDR IPv4 inválido"
}

dry_run() {
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 dry-run 82|81"
  tags_para "$n"
  local dest="${NETOPS_SC134_DEST_HOST:-}"
  if [[ -n "$dest" ]]; then
    recusa_curinga_ou_amplo "$dest" && die "destino curinga/CIDR amplo recusado"
  fi
  echo "=== dry-run netops-sc134-w vm=.$n (NÃO aplica) ==="
  echo "vm=.$n papel=$(papel_vm "$n")"
  echo "port=$PORT (somente TCP 443)"
  echo "cidr_suffix=/32"
  echo "edge=$EDGE"
  echo "tags: $TAG_PERMITE | $TAG_NEGA | $TAG_HOST | $TAG_HOST_NEGA"
  echo "session_dir=$SESSION_DIR"
  echo "destino: <REDACTED>  (nunca IP em stdout)"
  echo "recusas: SSH22 Winbox8291 HTTP80 API8728/8729 curinga 0.0.0.0/0 CIDR!=/32"
  echo
  echo "# DOCKER-USER (sanitizado):"
  echo "iptables -I $CHAIN <idx> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 -p tcp --dport 443 \\"
  echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
  echo "iptables -I $CHAIN <idx+1> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 \\"
  echo "  -m comment --comment $TAG_NEGA -j REJECT"
  echo
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=egress.$n"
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
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 apply 82|81"
  if [[ "${NETOPS_SC134_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply egress .$n recusado — defina NETOPS_SC134_ALLOWLIST_APPLY=1"
    echo "(Autonomia de Laboratório + guardas; trap obrigatório)."
    echo "iptables_touched=false"
    exit 78
  fi
  requer_root
  tags_para "$n"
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
    local line443
    line443=$(iptables -L "$CHAIN" --line-numbers -n \
      | awk -v t="$TAG_PERMITE" 'index($0,t){print $1; exit}')
    local idx_nega=$(( ${line443:-1} + 1 ))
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
  echo "APPLY_OK vm=.$n iptables_touched=true layer=egress.$n"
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
  local n
  n="$(normalizar_vm "$vm")" || die "uso: $0 remove 82|81"
  requer_root
  tags_para "$n"
  remover_por_comment "$TAG_NEGA" "$CHAIN" || true
  remover_por_comment "$TAG_PERMITE" "$CHAIN" || true
  remover_por_comment "$TAG_HOST_NEGA" "$CHAIN_HOST" || true
  remover_por_comment "$TAG_HOST" "$CHAIN_HOST" || true
  if iptables -S "$CHAIN" 2>/dev/null | grep -Fq "netops-sc134-w:${n}-" \
    || iptables -S "$CHAIN_HOST" 2>/dev/null | grep -Fq "netops-sc134-w:${n}-"; then
    die "ainda há regras netops-sc134-w:${n}-* — inspecione iptables -S"
  fi
  ok "cleanup SC-134 egress .$n OK — nenhuma regra netops-sc134-w:${n}-*"
  echo "REMOVE_OK vm=.$n iptables_touched=true"
}

status() {
  local n
  n="$(normalizar_vm "${vm:-82}")" || die "uso: $0 status 82|81"
  tags_para "$n"
  echo "=== netops-sc134-w .$n (sanitizado) ==="
  local c
  c=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF "netops-sc134-w:${n}-" || true)
  echo "DOCKER-USER tags: $c"
  c=$(iptables -S "$CHAIN_HOST" 2>/dev/null | grep -cF "netops-sc134-w:${n}-" || true)
  echo "INPUT tags: $c"
  iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-sc134-w:${n}-" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
  iptables -S "$CHAIN_HOST" 2>/dev/null | grep -F "netops-sc134-w:${n}-" \
    | sed -E 's/-d [^ ]+/-d <REDACTED>/g' || true
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  prepare) preparar ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  *)
    echo "uso: $0 selftest|dry-run|prepare|apply|remove|status  [82|81]" >&2
    exit 64
    ;;
esac
