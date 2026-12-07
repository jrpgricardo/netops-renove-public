#!/usr/bin/env bash
# F1 RO preflight — SC-CML-R / SC-FTG-R (fail-closed, default dry-run).
#
# Automação de metadados de sessão RO. NÃO autentica em .85/.86.
# NÃO lê valor de segredo. NÃO imprime host/IP/token/FP completo.
# NÃO toca iptables/nftables em dry-run (default).
#
# Uso:
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R status
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R prepare
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R verify
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R remove
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R dry-run
#   bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R apply --apply   # stub: exige sessão READY
#
# Fixture sintética (testes / lab local sem Compose):
#   NETOPS_F1_FIXTURE=scripts/f1/fixtures/pending-auth-cml \
#     bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R prepare
#
# Variáveis:
#   NETOPS_F1_SESSION_DIR  — dir de metadados (default /tmp/netops-f1-<gate>-$$ sanitizado)
#   NETOPS_F1_FIXTURE      — carrega fixture em prepare/status
#   NETOPS_F1_ALLOW_APPLY  — deve ser "1" além da flag --apply
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/f1-preflight-common.sh
source "$ROOT/lib/f1-preflight-common.sh"

GATE=""
ACTION=""
DO_APPLY=0
SESSION_DIR="${NETOPS_F1_SESSION_DIR:-}"
FIXTURE="${NETOPS_F1_FIXTURE:-}"

usage() {
  cat <<'EOF'
Uso: f1-ro-preflight.sh --gate SC-CML-R|SC-FTG-R <acao> [--apply]

Ações:
  status    — mostra metadados sanitizados + veredicto
  prepare   — materializa sessão a partir de fixture (ou stub PENDING_AUTH)
  verify    — fail-closed se alias/destino/fingerprint metadata ausentes
  remove    — limpa dir de sessão (metadados); não toca firewall
  dry-run   — prepare+verify sem apply; firewall_touched=false
  apply     — stub: exige --apply + NETOPS_F1_ALLOW_APPLY=1 + sessão READY
              recusa se PENDING_AUTH / MISSING_* (exit 6)

Nunca imprime host/IP/token. Nunca aplica allowlist em dry-run.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --gate)
      GATE="${2:-}"
      shift 2
      ;;
    --apply)
      DO_APPLY=1
      shift
      ;;
    --session-dir)
      SESSION_DIR="${2:-}"
      shift 2
      ;;
    --fixture)
      FIXTURE="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    status|prepare|verify|remove|dry-run|apply)
      ACTION="$1"
      shift
      ;;
    *)
      f1_die "$F1_RC_USAGE" "arg desconhecido: $1"
      ;;
  esac
done

[[ -n "$GATE" ]] || f1_die "$F1_RC_USAGE" "--gate obrigatório"
f1_validate_gate "$GATE" || f1_die "$F1_RC_USAGE" "gate inválido (use SC-CML-R ou SC-FTG-R)"
[[ -n "$ACTION" ]] || f1_die "$F1_RC_USAGE" "ação obrigatória"

gate_slug="$(echo "$GATE" | tr '[:upper:]' '[:lower:]')"
if [[ -z "$SESSION_DIR" ]]; then
  SESSION_DIR="${TMPDIR:-/tmp}/netops-f1-${gate_slug}-session"
fi

cmd_status() {
  f1_say "action=status"
  f1_say "lab_role=$(f1_gate_lab_role "$GATE")"
  f1_say "expected_aliases=$(f1_gate_aliases "$GATE" | paste -sd, -)"
  if [[ ! -d "$SESSION_DIR" ]]; then
    f1_say "session=absent"
    f1_say "verdict=PENDING_AUTH"
    return "$F1_RC_PENDING_AUTH"
  fi
  f1_say "session=present"
  F1_VERDICT_RC=$F1_RC_OK
  f1_evaluate "$SESSION_DIR"
  return "${F1_VERDICT_RC:-$F1_RC_OK}"
}

cmd_prepare() {
  f1_say "action=prepare"
  f1_say "mode=dry-run"
  mkdir -p "$SESSION_DIR"
  chmod 700 "$SESSION_DIR" 2>/dev/null || true

  if [[ -n "$FIXTURE" ]]; then
    f1_load_fixture "$FIXTURE" "$SESSION_DIR"
    f1_ok "fixture carregada (metadados apenas)"
  else
    # Stub default: PENDING_AUTH — sem inventar alias/destino/fp.
    f1_write_meta "$SESSION_DIR" gate.id "$GATE"
    f1_write_meta "$SESSION_DIR" auth.state "PENDING_AUTH"
    f1_write_meta "$SESSION_DIR" aliases.present "no"
    f1_write_meta "$SESSION_DIR" dest.present "no"
    f1_write_meta "$SESSION_DIR" dest.kind "absent"
    f1_write_meta "$SESSION_DIR" fingerprint.present "no"
    f1_write_meta "$SESSION_DIR" fingerprint.kind "absent"
    f1_write_meta "$SESSION_DIR" mode "dry-run"
    f1_write_meta "$SESSION_DIR" firewall_touched "false"
    f1_write_meta "$SESSION_DIR" source.kind "stub-pending"
    f1_ok "stub PENDING_AUTH (sem sessão real)"
  fi

  # Confirma gate da fixture bate com CLI.
  local g
  g="$(f1_read_meta "$SESSION_DIR" gate.id)"
  [[ "$g" == "$GATE" ]] || f1_die "$F1_RC_USAGE" "fixture gate≠CLI"

  f1_assert_no_firewall_touch "$SESSION_DIR"
  f1_say "firewall_touched=false"
  f1_say "iptables_touched=false"
  f1_say "nftables_touched=false"
  return 0
}

cmd_verify() {
  f1_say "action=verify"
  [[ -d "$SESSION_DIR" ]] || f1_die "$F1_RC_PENDING_AUTH" "sem sessão — rode prepare"

  f1_check_required_meta "$SESSION_DIR" \
    || f1_die "$F1_RC_MISSING_META" "metadados incompletos (alias/destino/fingerprint)"

  local aliases dest fp auth
  aliases="$(f1_read_meta "$SESSION_DIR" aliases.present)"
  dest="$(f1_read_meta "$SESSION_DIR" dest.present)"
  fp="$(f1_read_meta "$SESSION_DIR" fingerprint.present)"
  auth="$(f1_read_meta "$SESSION_DIR" auth.state)"

  # Fail-closed explícito por campo.
  [[ "$aliases" == "yes" ]] \
    || f1_die "$F1_RC_PENDING_AUTH" "alias metadata ausente → PENDING_AUTH"
  [[ "$dest" == "yes" ]] \
    || f1_die "$F1_RC_MISSING_META" "destino metadata ausente"
  [[ "$fp" == "yes" ]] \
    || f1_die "$F1_RC_MISSING_META" "fingerprint metadata ausente"
  [[ "$auth" == "READY" ]] \
    || f1_die "$F1_RC_PENDING_AUTH" "auth_state≠READY ($auth)"

  f1_assert_no_firewall_touch "$SESSION_DIR"
  f1_ok "verify metadados OK (sanitizado)"
  f1_say "verdict=READY"
  return 0
}

cmd_remove() {
  f1_say "action=remove"
  f1_say "mode=dry-run"
  if [[ -d "$SESSION_DIR" ]]; then
    # Só remove metadados da sessão local; nunca chama iptables/nft.
    rm -rf "$SESSION_DIR"
    f1_ok "sessão de metadados removida"
  else
    f1_ok "nada a remover"
  fi
  f1_say "firewall_touched=false"
  f1_say "iptables_touched=false"
  return 0
}

cmd_dry_run() {
  f1_say "action=dry-run"
  cmd_prepare
  # dry-run NÃO exige READY — reporta veredicto sem falhar só por PENDING_AUTH.
  F1_VERDICT_RC=$F1_RC_OK
  f1_evaluate "$SESSION_DIR" || true
  f1_say "iptables_touched=false"
  f1_say "dry_run=complete"
  # Exit code reflete veredicto (fail-closed informativo).
  return "${F1_VERDICT_RC:-$F1_RC_OK}"
}

cmd_apply() {
  f1_say "action=apply"
  # Stub fail-closed: apply nunca é default.
  if [[ "$DO_APPLY" -ne 1 || "${NETOPS_F1_ALLOW_APPLY:-0}" != "1" ]]; then
    f1_say "firewall_touched=false"
    f1_say "iptables_touched=false"
    f1_die "$F1_RC_APPLY_REFUSED" \
      "apply recusado — exige --apply E NETOPS_F1_ALLOW_APPLY=1 (default dry-run)"
  fi

  [[ -d "$SESSION_DIR" ]] || f1_die "$F1_RC_PENDING_AUTH" "sem contexto de sessão"

  F1_VERDICT_RC=$F1_RC_OK
  f1_evaluate "$SESSION_DIR"
  if [[ "${F1_VERDICT_RC}" -ne "$F1_RC_OK" ]]; then
    f1_say "firewall_touched=false"
    f1_say "iptables_touched=false"
    f1_die "$F1_RC_APPLY_REFUSED" \
      "apply recusado — sessão não READY (PENDING_AUTH/MISSING/BLOCKED)"
  fi

  # Mesmo READY: este stub NÃO aplica firewall (F1 default PROPOSED).
  # Apply real de allowlist exige decisão PM nomeada + script host-firewall dedicado.
  f1_say "firewall_touched=false"
  f1_say "iptables_touched=false"
  f1_say "allowlist_status=PROPOSED"
  f1_die "$F1_RC_APPLY_REFUSED" \
    "apply stub: allowlist F1 permanece PROPOSED — use host-firewall só com decisão PM nomeada"
}

case "$ACTION" in
  status)  cmd_status; exit $? ;;
  prepare) cmd_prepare; exit $? ;;
  verify)  cmd_verify; exit $? ;;
  remove)  cmd_remove; exit $? ;;
  dry-run) cmd_dry_run; exit $? ;;
  apply)   cmd_apply; exit $? ;;
  *) f1_die "$F1_RC_USAGE" "ação inválida" ;;
esac
