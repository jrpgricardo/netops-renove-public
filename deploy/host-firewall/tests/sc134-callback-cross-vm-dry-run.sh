#!/usr/bin/env bash
# Teste local (sem kernel): dry-run / selftest / bloqueio apply T1278.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
CBX="$ROOT/../sc134-callback-cross-vm.sh"

fail() { echo "FALHA: $*" >&2; exit 1; }

self="$(bash "$CBX" selftest)"
echo "$self" | grep -F SELFTEST_OK >/dev/null || fail "selftest"

dry="$(bash "$CBX" dry-run)"
echo "$dry" | grep -F 'iptables_touched=false' >/dev/null || fail "dry-run"
echo "$dry" | grep -F 'layer=callback.cross-vm' >/dev/null || fail "camada"
echo "$dry" | grep -F 'compose ports 3443' >/dev/null || fail "recusa publish"

set +e
out="$(bash "$CBX" apply 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 78 ]] || fail "apply sem flag deveria exit 78, foi $rc"
echo "$out" | grep -F BLOQUEADO >/dev/null || fail "apply deveria dizer BLOQUEADO"
echo "$out" | grep -F iptables_touched=false >/dev/null || fail "apply sem tocar kernel"

echo "PASS sc134-callback-cross-vm-dry-run"
