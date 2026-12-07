#!/usr/bin/env bash
# Biblioteca compartilhada — preflight RO F1 (SC-CML-R / SC-FTG-R).
# Sem host/IP/token/FP completo em stdout. Sem iptables/nftables.
# shellcheck shell=bash

# Códigos de saída estáveis (fail-closed).
readonly F1_RC_OK=0
readonly F1_RC_USAGE=2
readonly F1_RC_MISSING_META=3
readonly F1_RC_PENDING_AUTH=4
readonly F1_RC_BLOCKED=5
readonly F1_RC_APPLY_REFUSED=6
readonly F1_RC_FIREWALL_GUARD=7

f1_die() {
  local rc="${1:-1}"
  shift
  echo "ERRO: $*" >&2
  exit "$rc"
}

f1_ok() { echo "  OK  $*"; }

f1_meta() { echo "meta=$*"; }

# Nunca ecoar valor bruto. Só presença / kind / contagem.
f1_redact_guard() {
  # Heurística: se a mensagem parecer IPv4, token-like ou FP hex longo, aborta impressão.
  local msg="$*"
  if [[ "$msg" =~ (^|[^0-9])([0-9]{1,3}\.){3}[0-9]{1,3}([^0-9]|$) ]]; then
    f1_die "$F1_RC_USAGE" "saída recusada: possível host/IP (sanitização fail-closed)"
  fi
  if [[ "$msg" =~ [A-Fa-f0-9]{64} ]]; then
    f1_die "$F1_RC_USAGE" "saída recusada: possível fingerprint/token hex"
  fi
  if [[ "$msg" =~ (Bearer|eyJ|api_token|password=|token=) ]]; then
    f1_die "$F1_RC_USAGE" "saída recusada: possível segredo"
  fi
}

f1_say() {
  f1_redact_guard "$*"
  echo "$*"
}

f1_gate_aliases() {
  case "$1" in
    SC-CML-R)
      echo "cml-controller-ro"
      echo "cml-iosxe-lab-ro"
      ;;
    SC-FTG-R)
      echo "fortigate-lab-ro"
      ;;
    *)
      return 1
      ;;
  esac
}

f1_gate_lab_role() {
  case "$1" in
    SC-CML-R) echo "netops-cml-free" ;;
    SC-FTG-R) echo "netops-fortigate-lab" ;;
    *) return 1 ;;
  esac
}

f1_validate_gate() {
  case "${1:-}" in
    SC-CML-R|SC-FTG-R) return 0 ;;
    *) return 1 ;;
  esac
}

# Session dir: apenas metadados booleanos / enums. Nunca destination value.
f1_session_required_files() {
  cat <<'EOF'
gate.id
auth.state
aliases.present
dest.present
dest.kind
fingerprint.present
fingerprint.kind
mode
firewall_touched
EOF
}

f1_read_meta() {
  local dir="$1" key="$2"
  local f="$dir/$key"
  [[ -f "$f" ]] || return 1
  tr -d '[:space:]' <"$f"
}

f1_write_meta() {
  local dir="$1" key="$2" val="$3"
  mkdir -p "$dir"
  chmod 700 "$dir" 2>/dev/null || true
  # Recusa gravar valores que pareçam segredo/IP.
  f1_redact_guard "$val"
  printf '%s\n' "$val" >"$dir/$key"
  chmod 600 "$dir/$key" 2>/dev/null || true
}

f1_assert_no_firewall_touch() {
  local touched
  touched="$(f1_read_meta "$1" firewall_touched 2>/dev/null || echo false)"
  [[ "$touched" == "false" || "$touched" == "0" ]] \
    || f1_die "$F1_RC_FIREWALL_GUARD" "firewall_touched≠false — abortar"
}

# Carrega fixture sintética (dados de teste / dry-run local) para SESSION_DIR.
# Fixture NÃO contém host/IP/token — só flags.
f1_load_fixture() {
  local fixture_dir="$1" session_dir="$2"
  [[ -d "$fixture_dir" ]] || f1_die "$F1_RC_USAGE" "fixture ausente"
  mkdir -p "$session_dir"
  chmod 700 "$session_dir" 2>/dev/null || true
  local f
  for f in gate.id auth.state aliases.present dest.present dest.kind \
           fingerprint.present fingerprint.kind mode; do
    [[ -f "$fixture_dir/$f" ]] || f1_die "$F1_RC_MISSING_META" "fixture incompleta: $f"
    cp "$fixture_dir/$f" "$session_dir/$f"
    chmod 600 "$session_dir/$f" 2>/dev/null || true
  done
  printf 'false\n' >"$session_dir/firewall_touched"
  chmod 600 "$session_dir/firewall_touched" 2>/dev/null || true
  # Marca origem (nunca path completo com segredo).
  printf 'fixture\n' >"$session_dir/source.kind"
}

f1_check_required_meta() {
  local dir="$1"
  local missing=0
  local key
  while IFS= read -r key; do
    if [[ ! -f "$dir/$key" ]]; then
      echo "missing=$key" >&2
      missing=1
    fi
  done < <(f1_session_required_files)
  [[ "$missing" -eq 0 ]] || return 1
  return 0
}

f1_evaluate() {
  # Imprime veredicto sanitizado e devolve RC apropriado via variável F1_VERDICT_RC.
  local dir="$1"
  local auth aliases dest fp mode touched gate

  f1_check_required_meta "$dir" \
    || { F1_VERDICT_RC=$F1_RC_MISSING_META; echo "verdict=MISSING_META"; return; }

  gate="$(f1_read_meta "$dir" gate.id)"
  auth="$(f1_read_meta "$dir" auth.state)"
  aliases="$(f1_read_meta "$dir" aliases.present)"
  dest="$(f1_read_meta "$dir" dest.present)"
  fp="$(f1_read_meta "$dir" fingerprint.present)"
  mode="$(f1_read_meta "$dir" mode)"
  touched="$(f1_read_meta "$dir" firewall_touched)"

  f1_say "gate=$gate"
  f1_say "auth_state=$auth"
  f1_say "aliases_present=$aliases"
  f1_say "dest_present=$dest"
  f1_say "dest_kind=$(f1_read_meta "$dir" dest.kind)"
  f1_say "fingerprint_present=$fp"
  f1_say "fingerprint_kind=$(f1_read_meta "$dir" fingerprint.kind)"
  f1_say "mode=$mode"
  f1_say "firewall_touched=$touched"

  if [[ "$touched" != "false" && "$touched" != "0" ]]; then
    F1_VERDICT_RC=$F1_RC_FIREWALL_GUARD
    echo "verdict=FIREWALL_GUARD"
    return
  fi

  if [[ "$auth" == "PENDING_AUTH" || "$aliases" != "yes" ]]; then
    F1_VERDICT_RC=$F1_RC_PENDING_AUTH
    echo "verdict=PENDING_AUTH"
    return
  fi

  if [[ "$auth" == "BLOCKED" ]]; then
    F1_VERDICT_RC=$F1_RC_BLOCKED
    echo "verdict=BLOCKED"
    return
  fi

  if [[ "$dest" != "yes" ]]; then
    F1_VERDICT_RC=$F1_RC_MISSING_META
    echo "verdict=MISSING_DEST"
    return
  fi

  if [[ "$fp" != "yes" ]]; then
    F1_VERDICT_RC=$F1_RC_MISSING_META
    echo "verdict=MISSING_FINGERPRINT"
    return
  fi

  F1_VERDICT_RC=$F1_RC_OK
  echo "verdict=READY"
}
