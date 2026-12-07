#!/usr/bin/env bash
# SC-134-R · Allowlist TEMPORÁRIA de egress HTTPS leitura RB5009 (D-7-11).
#
# Tag: netops-rb5009-ro:*
# NÃO persiste (sem iptables-save). NÃO 0.0.0.0/0. NÃO publica portas.
# NÃO conecta à RB5009. Remover SEMPRE ao fim da sessão.
#
# Destino (authorized_destination / DEVICE_INSTALLATION_ALLOWLIST):
#   - IPv4 literal → CIDR /32 local, SEM consulta DNS
#   - hostname    → exige resolução DNS; falha fechada se não resolver
#   - curinga / CIDR amplo / portas ≠ 443 → recusa
#
# Uso (lab-a, sudo):
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh prepare
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh dry-run
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh apply
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh remove
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh status
#   sudo bash deploy/host-firewall/rb5009-ro-session.sh verify-deny
#
# Nunca imprime IP/host/CIDR em stdout (apenas metadados sanitizados).
set -euo pipefail

SESSION_DIR="${NETOPS_RB5009_RO_SESSION_DIR:-/run/netops/sc134r-ro}"
CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
CHAIN_HOST="${NETOPS_INPUT_CHAIN:-INPUT}"
EDGE="${NETOPS_EDGE_BRIDGE:-netops-edge0}"
TAG_PERMITE="netops-rb5009-ro:permite-443"
TAG_HOST="netops-rb5009-ro:host-permite-443"
TAG_NEGA="netops-rb5009-ro:nega-outros"
TAG_HOST_NEGA="netops-rb5009-ro:host-nega-outros"
PORT_FILE="$SESSION_DIR/port"
CIDR_FILE="$SESSION_DIR/cidr.min"
HOST_FILE="$SESSION_DIR/host.exact"
KIND_FILE="$SESSION_DIR/dest.kind"
COMPOSE_DIR="${NETOPS_COMPOSE_DIR:-$(cd "$(dirname "$0")/../compose" && pwd)}"
ENV_FILE="${NETOPS_ENV_FILE:-$COMPOSE_DIR/.env}"

acao="${1:-}"

die() { echo "ERRO: $*" >&2; exit 1; }
ok() { echo "  OK  $*"; }

requer_root() {
  [[ "${EUID}" -eq 0 ]] || die "precisa de root (sudo)"
}

# IPv4 literal estrito: 4 octetos 0–255. Recusa leading junk / CIDR / hostname.
eh_ipv4_literal() {
  local h="$1"
  [[ "$h" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  local a="${BASH_REMATCH[1]}" b="${BASH_REMATCH[2]}" c="${BASH_REMATCH[3]}" d="${BASH_REMATCH[4]}"
  for o in "$a" "$b" "$c" "$d"; do
    [[ "$o" -ge 0 && "$o" -le 255 ]] || return 1
    # Recusa octeto com zero à esquerda ambíguo (ex.: 01), exceto "0"
    [[ "$o" == "0" || "$o" =~ ^[1-9][0-9]*$ ]] || return 1
  done
  return 0
}

recusa_curinga_ou_amplo() {
  local h="$1"
  case "$h" in
    ""|"*"|"0.0.0.0"|"0.0.0.0/0"|"::/0"|"any"|"ANY") return 0 ;;
  esac
  # CIDR já na entrada do destino tenant/instalação — só aceitamos host exact ou IP literal
  if [[ "$h" == */* ]]; then
    return 0
  fi
  # Sufixo de domínio (.exemplo) na allowlist de instalação não é CIDR de firewall
  if [[ "$h" == .* ]]; then
    return 0
  fi
  return 1
}

# Resolve hostname → IPv4. Falha fechada se 0 ou >1 família inesperada sem A.
resolver_hostname_ipv4() {
  local h="$1" ip=""
  # getent ahostsv4: só A records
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

# Origem do host exact (sem imprimir): DEVICE_INSTALLATION_ALLOWLIST no .env,
# senão authorized_destination via psql (netops_admin).
obter_host_exact() {
  local from_env="" from_db=""
  if [[ -f "$ENV_FILE" ]]; then
    from_env="$(grep -E '^DEVICE_INSTALLATION_ALLOWLIST=' "$ENV_FILE" | head -1 \
      | cut -d= -f2- | tr -d '[:space:]' | cut -d, -f1)"
  fi
  if [[ -n "$from_env" ]]; then
    printf '%s' "$from_env"
    return 0
  fi
  if command -v docker >/dev/null && [[ -f "$COMPOSE_DIR/docker-compose.yml" ]]; then
    from_db="$(
      docker compose -f "$COMPOSE_DIR/docker-compose.yml" exec -T postgres \
        psql -U netops_admin -d netops -tAc \
        "SELECT value FROM authorized_destination WHERE kind = 'host' ORDER BY priority DESC, created_at DESC LIMIT 1;" \
        2>/dev/null | tr -d '[:space:]'
    )"
  fi
  [[ -n "$from_db" ]] || die "sem DEVICE_INSTALLATION_ALLOWLIST nem authorized_destination.host"
  printf '%s' "$from_db"
}

# derive CIDR /32 → arquivos de sessão. Nunca echo do valor.
preparar() {
  requer_root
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
  printf '443\n' >"$PORT_FILE"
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

  # Recusas de CIDR amplo mesmo se alguém adulterar o arquivo depois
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
  printf 'destino %s 443\n' "$cidr" >"$SESSION_DIR/destino.conf"
  chmod 600 "$SESSION_DIR/destino.conf"

  echo "PREPARE_OK kind=$kind cidr_suffix=/32 port=443 session=$SESSION_DIR"
  echo "DNS_USED=$([[ "$kind" == hostname ]] && echo yes || echo no)"
}

ler_cidr_porta() {
  [[ -d "$SESSION_DIR" ]] || die "sessão ausente: $SESSION_DIR"
  [[ -f "$CIDR_FILE" ]] || die "falta $CIDR_FILE — rode prepare antes"
  [[ -f "$PORT_FILE" ]] || die "falta $PORT_FILE"
  CIDR="$(tr -d '[:space:]' <"$CIDR_FILE")"
  PORT="$(tr -d '[:space:]' <"$PORT_FILE")"
  [[ "$PORT" == "443" ]] || die "porta de sessão deve ser 443 (leitura HTTPS)"
  [[ "$CIDR" == */32 ]] || die "CIDR de sessão deve ser /32 (mínimo)"
  [[ "$CIDR" != "0.0.0.0/0" && "$CIDR" != "::/0" ]] || die "curinga recusado"
  local ip="${CIDR%/*}"
  eh_ipv4_literal "$ip" || die "CIDR IPv4 inválido (sanitizado)"
}

# Mostra o que SERIA aplicado — sem tocar iptables. Mascara -d.
dry_run() {
  requer_root
  # Se ainda não há cidr, tenta prepare (pode falhar fechado em hostname sem DNS)
  if [[ ! -f "$CIDR_FILE" ]]; then
    ok "cidr.min ausente — executando prepare antes do dry-run"
    preparar
  else
    # Revalida classificação se host.exact existir
    if [[ -f "$HOST_FILE" ]]; then
      local h
      h="$(tr -d '[:space:]' <"$HOST_FILE")"
      if eh_ipv4_literal "$h"; then
        local expect="${h}/32"
        local got
        got="$(tr -d '[:space:]' <"$CIDR_FILE")"
        [[ "$got" == "$expect" ]] || die "dry-run: cidr.min diverge do IPv4 literal em host.exact"
        ok "revalidação IPv4 literal → /32 consistente (sem DNS)"
      fi
    fi
  fi
  ler_cidr_porta

  local kind="unknown"
  [[ -f "$KIND_FILE" ]] && kind="$(tr -d '[:space:]' <"$KIND_FILE")"

  echo "=== dry-run netops-rb5009-ro (NÃO aplica) ==="
  echo "kind=$kind"
  echo "port=$PORT (somente TCP 443)"
  echo "cidr_suffix=/32"
  echo "edge=$EDGE"
  echo "tags: $TAG_PERMITE | $TAG_NEGA | $TAG_HOST | $TAG_HOST_NEGA"
  echo "recusas: SSH22 Winbox8291 HTTP80 API8728/8729 curinga 0.0.0.0/0 CIDR!=/32"
  echo
  echo "# DOCKER-USER (sanitizado):"
  echo "iptables -I $CHAIN <idx> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 -p tcp --dport 443 \\"
  echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
  echo "iptables -I $CHAIN <idx+1> -i $EDGE ! -o $EDGE -d <CIDR_REDACTED>/32 \\"
  echo "  -m comment --comment $TAG_NEGA -j REJECT"
  echo
  echo "# INPUT (sanitizado):"
  echo "iptables -I $CHAIN_HOST <idx> -i $EDGE -d <CIDR_REDACTED>/32 -p tcp --dport 443 \\"
  echo "  -m comment --comment $TAG_HOST -j ACCEPT"
  echo "iptables -I $CHAIN_HOST <idx+1> -i $EDGE -d <CIDR_REDACTED>/32 \\"
  echo "  -m comment --comment $TAG_HOST_NEGA -j REJECT"
  echo
  echo "DRY_RUN_OK would_apply=false iptables_touched=false"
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
  requer_root
  ler_cidr_porta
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

  # Nega qualquer outro tráfego da edge para o CIDR da sessão (após ACCEPT 443).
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
  # Ordem: negas depois permite (qualquer ordem por comment funciona)
  remover_por_comment "$TAG_NEGA" "$CHAIN" || true
  remover_por_comment "$TAG_PERMITE" "$CHAIN" || true
  remover_por_comment "$TAG_HOST_NEGA" "$CHAIN_HOST" || true
  remover_por_comment "$TAG_HOST" "$CHAIN_HOST" || true
  if iptables -S "$CHAIN" 2>/dev/null | grep -Fq 'netops-rb5009-ro' \
    || iptables -S "$CHAIN_HOST" 2>/dev/null | grep -Fq 'netops-rb5009-ro'; then
    die "ainda há regras netops-rb5009-ro — inspecione iptables -S"
  fi
  ok "cleanup SC-134-R OK — nenhuma regra netops-rb5009-ro:*"
}

status() {
  echo "=== regras netops-rb5009-ro (sanitizado) ==="
  local n
  n=$(iptables -S "$CHAIN" 2>/dev/null | grep -cF 'netops-rb5009-ro' || true)
  echo "DOCKER-USER tags: $n"
  n=$(iptables -S "$CHAIN_HOST" 2>/dev/null | grep -cF 'netops-rb5009-ro' || true)
  echo "INPUT tags: $n"
  iptables -S "$CHAIN" 2>/dev/null | grep -F 'netops-rb5009-ro' \
    | sed -E 's/-d [^ ]+/-d <CIDR_REDACTED>/g' || echo "(nenhuma em DOCKER-USER)"
  iptables -S "$CHAIN_HOST" 2>/dev/null | grep -F 'netops-rb5009-ro' \
    | sed -E 's/-d [^ ]+/-d <CIDR_REDACTED>/g' || echo "(nenhuma em INPUT)"
}

verify_deny() {
  requer_root
  ler_cidr_porta
  local bad=0 p
  for p in 22 8291 80 8728 8729; do
    if iptables -S "$CHAIN" | grep -F -- "-d $CIDR" | grep -E "dport $p($| )" | grep -q ACCEPT; then
      echo "FALHA: ACCEPT indevido dport $p para CIDR da sessão" >&2
      bad=1
    else
      ok "sem ACCEPT dport $p para CIDR da sessão"
    fi
  done
  # ACCEPT tagged só pode ser dport 443; REJECT nega-outros não tem dport
  if iptables -S "$CHAIN" 2>/dev/null | grep -F 'netops-rb5009-ro' | grep ACCEPT | grep -qv 'dport 443'; then
    echo "FALHA: ACCEPT netops-rb5009-ro com porta ≠ 443" >&2
    bad=1
  else
    ok "ACCEPT netops-rb5009-ro apenas dport 443"
  fi
  if ! regra_existe "$TAG_NEGA" "$CHAIN"; then
    echo "FALHA: falta $TAG_NEGA (outros tráfegos ao CIDR não negados)" >&2
    bad=1
  else
    ok "$TAG_NEGA presente"
  fi
  if ! regra_existe "$TAG_HOST_NEGA" "$CHAIN_HOST"; then
    echo "FALHA: falta $TAG_HOST_NEGA" >&2
    bad=1
  else
    ok "$TAG_HOST_NEGA presente"
  fi
  if iptables -S "$CHAIN" 2>/dev/null | grep -F 'netops-rb5009-ro' | grep -Eq '0\.0\.0\.0/0|::/0'; then
    echo "FALHA: curinga na regra de sessão" >&2
    bad=1
  else
    ok "sem curinga nas regras de sessão"
  fi
  [[ "$bad" -eq 0 ]] || die "verify-deny falhou"
  ok "verify-deny PASS"
}

# Testes unitários locais do classificador (sem rede / sem iptables).
selftest() {
  eh_ipv4_literal "192.0.2.10" || die "selftest: 192.0.2.10 deveria ser IPv4"
  eh_ipv4_literal "10.0.0.1" || die "selftest: 10.0.0.1 deveria ser IPv4"
  eh_ipv4_literal "rb5009lab01" && die "selftest: hostname não é IPv4"
  eh_ipv4_literal "192.0.2.10/32" && die "selftest: CIDR não é literal"
  eh_ipv4_literal "192.0.2.256" && die "selftest: octeto 256 inválido"
  eh_ipv4_literal "01.2.3.4" && die "selftest: zero à esquerda recusado"
  recusa_curinga_ou_amplo "0.0.0.0/0" || die "selftest: curinga deveria recusar"
  recusa_curinga_ou_amplo "10.0.0.0/8" || die "selftest: CIDR amplo deveria recusar"
  recusa_curinga_ou_amplo ".lab.example" || die "selftest: sufixo deveria recusar"
  recusa_curinga_ou_amplo "192.0.2.10" && die "selftest: IPv4 literal não é curinga"
  ok "selftest classificador PASS"
}

case "$acao" in
  prepare) preparar ;;
  dry-run) dry_run ;;
  apply) aplicar; status; verify_deny ;;
  remove) remover; status ;;
  status) status ;;
  verify-deny) verify_deny ;;
  selftest) selftest ;;
  *)
    echo "uso: $0 prepare|dry-run|apply|remove|status|verify-deny|selftest" >&2
    exit 64
    ;;
esac
