#!/usr/bin/env bash
# T1278 · Callback mTLS cross-VM: AWX Lab (.81) → web:3443 (.82).
#
# Roda na VM web (lab-a / .82). NÃO publica 3443 via Compose `ports`.
# Encaminha sob underlay /32 → IP do contêiner web na bridge edge, com tags
# removíveis. Sem acesso inverso (.82→.81). Sem outras portas. Sem RB5009.
#
# Camadas:
#   nat PREROUTING  DNAT  src=.81/32 dst=.82/32 dport=3443 → <web>:3443
#   DOCKER-USER     ACCEPT src=.81/32 dst=<web>/32 dport=3443
#   DOCKER-USER     DROP   src=.81/32 dst=EDGE_NET (resto)
#
# Uso:
#   bash sc134-callback-cross-vm.sh selftest
#   bash sc134-callback-cross-vm.sh dry-run
#   sudo NETOPS_SC134_CALLBACK_CROSS_VM_APPLY=1 bash sc134-callback-cross-vm.sh apply
#   sudo bash sc134-callback-cross-vm.sh remove
#   sudo bash sc134-callback-cross-vm.sh status
set -euo pipefail

CHAIN="${NETOPS_DOCKER_USER_CHAIN:-DOCKER-USER}"
EDGE_NET="${NETOPS_AWX_EDGE_NET:-172.31.241.0/24}"
PORT="${NETOPS_AWX_CALLBACK_PORT:-3443}"
WEB_NAME="${NETOPS_CALLBACK_WEB_CONTAINER:-compose-web-1}"
EDGE_NET_NAME="${NETOPS_EDGE_DOCKER_NET:-compose_netops-edge}"

# Underlay lab (docs/runbooks/topologia-vms-netops.md). Sobrescrevível.
SRC_IP="${NETOPS_E2E_UNDERLAY_IP:-10.0.2.81}"
DST_IP="${NETOPS_DEV_A_UNDERLAY_IP:-10.0.2.82}"

TAG_DNAT="${NETOPS_SC134_CBX_TAG_DNAT:-netops-sc134-cbx:dnat}"
TAG_PERMITE="${NETOPS_SC134_CBX_TAG_PERMITE:-netops-sc134-cbx:permite}"
TAG_NEGA="${NETOPS_SC134_CBX_TAG_NEGA:-netops-sc134-cbx:nega}"

acao="${1:-}"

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

validar_ips() {
  eh_ipv4_literal "$SRC_IP" || die "NETOPS_E2E_UNDERLAY_IP inválido"
  eh_ipv4_literal "$DST_IP" || die "NETOPS_DEV_A_UNDERLAY_IP inválido"
  recusa_curinga "$SRC_IP" && die "origem curinga recusada"
  recusa_curinga "$DST_IP" && die "destino curinga recusado"
  [[ "$SRC_IP" != "$DST_IP" ]] || die "origem e destino underlay iguais"
  [[ "$PORT" == "3443" ]] || die "porta deve ser 3443 (web mTLS)"
}

resolver_web_ip() {
  local ip=""
  # Preferir IP na bridge edge (172.31.241.0/24); web também está em data.
  ip="$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{println $k $v.IPAddress}}{{end}}' "$WEB_NAME" 2>/dev/null \
    | awk -v net="$EDGE_NET_NAME" '$1==net {print $2; exit}')"
  if [[ -z "$ip" ]]; then
    ip="$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{println $v.IPAddress}}{{end}}' "$WEB_NAME" 2>/dev/null \
      | grep -E '^172\.31\.241\.' | head -1 || true)"
  fi
  eh_ipv4_literal "${ip:-}" || die "não resolveu IP edge do contêiner web ($WEB_NAME / $EDGE_NET_NAME)"
  echo "$ip"
}

regra_filtro_existe() {
  local comment="$1"
  iptables -S "$CHAIN" 2>/dev/null | grep -F -- "$comment" >/dev/null
}

regra_nat_existe() {
  local comment="$1"
  iptables -t nat -S PREROUTING 2>/dev/null | grep -F -- "$comment" >/dev/null
}

selftest() {
  validar_ips
  [[ "$TAG_PERMITE" == *cbx* ]] || die "tag permite"
  [[ "$TAG_DNAT" == *cbx* ]] || die "tag dnat"
  echo "  OK  selftest callback-cross-vm PASS (iptables_touched=false)"
  echo "SELFTEST_OK layer=callback.cross-vm"
}

dry_run() {
  validar_ips
  echo "=== dry-run sc134-callback-cross-vm (NÃO aplica) ==="
  echo "chain_filter=$CHAIN chain_nat=PREROUTING port=$PORT"
  echo "src=<E2E_UNDERLAY_REDACTED>/32 dst_host=<DEV_A_UNDERLAY_REDACTED>/32"
  echo "dst_web=<WEB_CONTAINER_EDGE_REDACTED>/32 (resolve no apply)"
  echo "tags: $TAG_DNAT | $TAG_PERMITE | $TAG_NEGA"
  echo "recusas: compose ports 3443; 0.0.0.0/0; persistência; acesso inverso"
  echo "iptables -t nat -A PREROUTING -s <SRC>/32 -d <DST>/32 -p tcp --dport $PORT \\"
  echo "  -m comment --comment $TAG_DNAT -j DNAT --to-destination <WEB>:$PORT"
  echo "iptables -I $CHAIN -s <SRC>/32 -d <WEB>/32 -p tcp --dport $PORT \\"
  echo "  -m comment --comment $TAG_PERMITE -j ACCEPT"
  echo "iptables -A $CHAIN -s <SRC>/32 -d $EDGE_NET \\"
  echo "  -m comment --comment $TAG_NEGA -j DROP"
  echo "DRY_RUN_OK would_apply=false iptables_touched=false layer=callback.cross-vm"
}

aplicar() {
  if [[ "${NETOPS_SC134_CALLBACK_CROSS_VM_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply callback cross-VM — defina NETOPS_SC134_CALLBACK_CROSS_VM_APPLY=1 (lab + trap)."
    echo "iptables_touched=false"
    exit 78
  fi
  requer_root
  validar_ips

  if ! iptables -L "$CHAIN" -n >/dev/null 2>&1; then
    die "chain $CHAIN inexistente — subir Docker/Compose antes"
  fi

  local web_ip
  web_ip="$(resolver_web_ip)"

  # Confirma que 3443 NÃO está publicado no host (compose ports).
  if ss -ltn 2>/dev/null | grep -qE '[:.]3443\s'; then
    # Aceita apenas se for bind inexistente / ou já nosso DNAT sem listener —
    # ss mostra LISTEN. Se houver LISTEN em 3443, aborta (publish indesejado).
    if ss -ltn 2>/dev/null | grep -E '[:.]3443\s' | grep -qv '127.0.0.1'; then
      die "3443 já em LISTEN não-loopback — recusa (não usar compose publish)"
    fi
    if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:3443|\[::\]:3443'; then
      die "3443 publicado em 0.0.0.0 — recusa"
    fi
  fi

  if ! regra_nat_existe "$TAG_DNAT"; then
    iptables -t nat -A PREROUTING -s "${SRC_IP}/32" -d "${DST_IP}/32" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_DNAT" -j DNAT --to-destination "${web_ip}:${PORT}"
    echo "aplicada: $TAG_DNAT"
  else
    echo "já presente: $TAG_DNAT"
  fi

  if ! regra_filtro_existe "$TAG_PERMITE"; then
    iptables -I "$CHAIN" -s "${SRC_IP}/32" -d "${web_ip}/32" -p tcp --dport "$PORT" \
      -m comment --comment "$TAG_PERMITE" -j ACCEPT
    echo "aplicada: $TAG_PERMITE"
  else
    echo "já presente: $TAG_PERMITE"
  fi

  if ! regra_filtro_existe "$TAG_NEGA"; then
    iptables -A "$CHAIN" -s "${SRC_IP}/32" -d "$EDGE_NET" \
      -m comment --comment "$TAG_NEGA" -j DROP
    echo "aplicada: $TAG_NEGA"
  else
    echo "já presente: $TAG_NEGA"
  fi

  echo "APPLY_OK layer=callback.cross-vm iptables_touched=true publish_3443=false"
}

remover_nat_por_comment() {
  local comment="$1" n=0
  while regra_nat_existe "$comment"; do
    # Reconstroi spec a partir da linha listada (IP pode ter mudado).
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
  local comment="$1" n=0
  while regra_filtro_existe "$comment"; do
    local line
    line="$(iptables -S "$CHAIN" | grep -F -- "$comment" | head -1)"
    [[ -n "$line" ]] || break
    # shellcheck disable=SC2086
    eval "iptables ${line/-A/-D}" || \
      eval "iptables ${line/-I/-D}" || true
    # -S mostra -A mesmo para regras inseridas com -I
    n=$((n + 1))
    [[ "$n" -gt 20 ]] && die "falha ao remover filtro $comment"
  done
  echo "removida(s) filter: $comment (passagens=$n)"
}

remover() {
  requer_root
  remover_filtro_por_comment "$TAG_PERMITE" || true
  remover_filtro_por_comment "$TAG_NEGA" || true
  remover_nat_por_comment "$TAG_DNAT" || true
  if regra_filtro_existe "$TAG_PERMITE" || regra_filtro_existe "$TAG_NEGA" || regra_nat_existe "$TAG_DNAT"; then
    echo "ainda há regras tagged — inspecione: iptables -S $CHAIN | grep sc134-cbx" >&2
    exit 3
  fi
  echo "REMOVE_OK layer=callback.cross-vm iptables_touched=true"
}

status() {
  echo "=== filter $CHAIN (sc134-cbx) ==="
  iptables -S "$CHAIN" 2>/dev/null | grep -F "netops-sc134-cbx" || echo "(nenhuma)"
  echo "=== nat PREROUTING (sc134-cbx) ==="
  iptables -t nat -S PREROUTING 2>/dev/null | grep -F "netops-sc134-cbx" || echo "(nenhuma)"
  echo "=== publish check ==="
  if ss -ltn 2>/dev/null | grep -qE '0\.0\.0\.0:3443|\[::\]:3443'; then
    echo "LISTEN_3443=wildcard (INESPERADO)"
  else
    echo "LISTEN_3443=absent_or_loopback_only (ok)"
  fi
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  resolve-web)
    validar_ips
    # só para diagnóstico local — não imprime em evidência versionada
    resolver_web_ip >/dev/null && ok "web edge IP resolvido"
    ;;
  *)
    echo "uso: $0 selftest|dry-run|apply|remove|status|resolve-web" >&2
    exit 64
    ;;
esac
