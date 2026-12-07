#!/usr/bin/env bash
# Testes sintéticos — F1 RO preflight dry-run (sem firewall, sem secrets, sem rede lab).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$ROOT/f1-ro-preflight.sh"
FIX="$ROOT/fixtures"
WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/f1-preflight-test.XXXXXX")"
trap 'rm -rf "$WORKDIR"' EXIT

fail() { echo "FALHA: $*" >&2; exit 1; }
pass() { echo "  OK  $*"; }

run() {
  # Uso: run <rc_esperado> <args...>
  local expect="$1"
  shift
  local out rc
  set +e
  out="$(bash "$BIN" "$@" 2>&1)"
  rc=$?
  set -e
  [[ "$rc" -eq "$expect" ]] || {
    echo "$out" >&2
    fail "rc=$rc esperado=$expect args=$*"
  }
  # Sanitização: saída não deve conter IPv4 nem token-like.
  if echo "$out" | grep -E '([0-9]{1,3}\.){3}[0-9]{1,3}' >/dev/null; then
    fail "saída contém possível IP"
  fi
  if echo "$out" | grep -Ei 'Bearer|eyJ|api_token=|password=' >/dev/null; then
    fail "saída contém possível segredo"
  fi
  printf '%s\n' "$out"
}

echo "== pending-auth CML dry-run =="
S1="$WORKDIR/cml-pending"
out="$(run 4 --gate SC-CML-R --session-dir "$S1" --fixture "$FIX/pending-auth-cml" dry-run)"
echo "$out" | grep -F 'verdict=PENDING_AUTH' >/dev/null || fail "pending CML"
echo "$out" | grep -F 'iptables_touched=false' >/dev/null || fail "iptables CML"
pass "pending-auth CML"

echo "== pending-auth FTG status =="
S2="$WORKDIR/ftg-pending"
bash "$BIN" --gate SC-FTG-R --session-dir "$S2" --fixture "$FIX/pending-auth-ftg" prepare >/dev/null
out="$(run 4 --gate SC-FTG-R --session-dir "$S2" status)"
echo "$out" | grep -F 'verdict=PENDING_AUTH' >/dev/null || fail "pending FTG"
pass "pending-auth FTG"

echo "== missing dest CML verify =="
S3="$WORKDIR/cml-nodest"
bash "$BIN" --gate SC-CML-R --session-dir "$S3" --fixture "$FIX/missing-dest-cml" prepare >/dev/null
set +e
out="$(bash "$BIN" --gate SC-CML-R --session-dir "$S3" verify 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 3 ]] || fail "missing dest rc=$rc"
echo "$out" | grep -F 'destino metadata ausente' >/dev/null || fail "msg dest"
pass "missing dest"

echo "== missing fp FTG verify =="
S4="$WORKDIR/ftg-nofp"
bash "$BIN" --gate SC-FTG-R --session-dir "$S4" --fixture "$FIX/missing-fp-ftg" prepare >/dev/null
set +e
out="$(bash "$BIN" --gate SC-FTG-R --session-dir "$S4" verify 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 3 ]] || fail "missing fp rc=$rc"
echo "$out" | grep -F 'fingerprint metadata ausente' >/dev/null || fail "msg fp"
pass "missing fingerprint"

echo "== ready CML verify =="
S5="$WORKDIR/cml-ready"
bash "$BIN" --gate SC-CML-R --session-dir "$S5" --fixture "$FIX/ready-cml" prepare >/dev/null
out="$(run 0 --gate SC-CML-R --session-dir "$S5" verify)"
echo "$out" | grep -F 'verdict=READY' >/dev/null || fail "ready CML"
pass "ready CML verify"

echo "== ready FTG verify =="
S6="$WORKDIR/ftg-ready"
bash "$BIN" --gate SC-FTG-R --session-dir "$S6" --fixture "$FIX/ready-ftg" prepare >/dev/null
out="$(run 0 --gate SC-FTG-R --session-dir "$S6" verify)"
echo "$out" | grep -F 'verdict=READY' >/dev/null || fail "ready FTG"
pass "ready FTG verify"

echo "== apply sem flags (default dry-run) =="
set +e
out="$(bash "$BIN" --gate SC-CML-R --session-dir "$S5" apply 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 6 ]] || fail "apply sem flag rc=$rc"
echo "$out" | grep -F 'iptables_touched=false' >/dev/null || fail "apply sem flag firewall"
pass "apply recusado sem flags"

echo "== apply PENDING_AUTH mesmo com flags =="
set +e
out="$(
  NETOPS_F1_ALLOW_APPLY=1 bash "$BIN" --gate SC-CML-R --session-dir "$S1" --apply apply 2>&1
)"
rc=$?
set -e
[[ "$rc" -eq 6 ]] || fail "apply pending rc=$rc"
echo "$out" | grep -F 'iptables_touched=false' >/dev/null || fail "apply pending firewall"
pass "apply PENDING_AUTH recusado"

echo "== apply READY ainda stub PROPOSED =="
set +e
out="$(
  NETOPS_F1_ALLOW_APPLY=1 bash "$BIN" --gate SC-CML-R --session-dir "$S5" --apply apply 2>&1
)"
rc=$?
set -e
[[ "$rc" -eq 6 ]] || fail "apply ready stub rc=$rc"
echo "$out" | grep -F 'allowlist_status=PROPOSED' >/dev/null || fail "PROPOSED"
echo "$out" | grep -F 'firewall_touched=false' >/dev/null || fail "ready apply firewall"
pass "apply READY permanece stub"

echo "== remove =="
out="$(run 0 --gate SC-FTG-R --session-dir "$S6" remove)"
echo "$out" | grep -F 'iptables_touched=false' >/dev/null || fail "remove firewall"
[[ ! -d "$S6" ]] || fail "session dir deveria sumir"
pass "remove"

echo "== stub prepare sem fixture =="
S7="$WORKDIR/stub"
bash "$BIN" --gate SC-FTG-R --session-dir "$S7" prepare >/dev/null
set +e
out="$(bash "$BIN" --gate SC-FTG-R --session-dir "$S7" status 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 4 ]] || fail "stub status rc=$rc"
echo "$out" | grep -F 'PENDING_AUTH' >/dev/null || fail "stub pending"
pass "stub prepare"

echo "PASS f1-ro-preflight-dry-run"
