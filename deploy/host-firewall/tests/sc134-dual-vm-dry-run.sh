#!/usr/bin/env bash
# Teste local (sem kernel): dry-run / selftest dual-VM SC-134.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DUAL="$ROOT/sc134-dual-vm.sh"
EGRESS="$ROOT/sc134-write-egress.sh"

fail() { echo "FALHA: $*" >&2; exit 1; }

self="$(bash "$DUAL" selftest)"
echo "$self" | grep -F SELFTEST_OK >/dev/null || fail "selftest dual"

dry="$(bash "$DUAL" dry-run)"
echo "$dry" | grep -F 'iptables_touched=false' >/dev/null || fail "dry-run dual"
echo "$dry" | grep -F 'layer=egress.82' >/dev/null || fail "camada 82"
echo "$dry" | grep -F 'layer=egress.81' >/dev/null || fail "camada 81"
echo "$dry" | grep -F 'layer=callback.cross-vm' >/dev/null || fail "callback"
echo "$dry" | grep -F 'layer=awx-api.82' >/dev/null || fail "awx-api 82"
echo "$dry" | grep -F 'layer=awx-api.81' >/dev/null || fail "awx-api 81"

trap_out="$(bash "$DUAL" trap-plan)"
echo "$trap_out" | grep -F 'netops-sc134-awx' >/dev/null || fail "trap awx tags"
echo "$trap_out" | grep -F TRAP_PLAN_OK >/dev/null || fail "trap-plan"

set +e
out="$(bash "$EGRESS" apply 82 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 78 ]] || fail "apply 82 deveria exit 78, foi $rc"
echo "$out" | grep -F BLOQUEADO >/dev/null || fail "apply deveria dizer BLOQUEADO"
echo "$out" | grep -F iptables_touched=false >/dev/null || fail "apply sem tocar kernel"

set +e
out80="$(bash "$EGRESS" dry-run 80 2>&1)"
rc80=$?
set -e
[[ "$rc80" -ne 0 ]] || fail "vm 80 deveria recusar"

echo "PASS sc134-dual-vm-dry-run"
