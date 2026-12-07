#!/usr/bin/env bash
# Teste local (sem kernel): dry-run / selftest / bloqueio apply T1282.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AWX="$ROOT/sc134-awx-api-cross-vm.sh"

fail() { echo "FALHA: $*" >&2; exit 1; }

self="$(bash "$AWX" selftest)"
echo "$self" | grep -F SELFTEST_OK >/dev/null || fail "selftest"
echo "$self" | grep -F 'layer=awx-api.cross-vm' >/dev/null || fail "layer selftest"

for n in 82 81; do
  dry="$(bash "$AWX" dry-run "$n")"
  echo "$dry" | grep -F 'iptables_touched=false' >/dev/null || fail "dry-run $n"
  echo "$dry" | grep -F "layer=awx-api.$n" >/dev/null || fail "camada $n"
done

dry82="$(bash "$AWX" dry-run 82)"
echo "$dry82" | grep -F 'publish 3443' >/dev/null || fail "recusa 3443 .82"

dry81="$(bash "$AWX" dry-run 81)"
echo "$dry81" | grep -F '127.0.0.1' >/dev/null || fail "loopback .81"
echo "$dry81" | grep -F 'netops-sc134-awx:dnat' >/dev/null || fail "tag dnat"

set +e
out="$(bash "$AWX" apply 82 2>&1)"
rc=$?
set -e
[[ "$rc" -eq 78 ]] || fail "apply sem flag deveria exit 78, foi $rc"
echo "$out" | grep -F BLOQUEADO >/dev/null || fail "apply deveria dizer BLOQUEADO"
echo "$out" | grep -F iptables_touched=false >/dev/null || fail "apply sem tocar kernel"

set +e
out81="$(bash "$AWX" apply 81 2>&1)"
rc81=$?
set -e
[[ "$rc81" -eq 78 ]] || fail "apply 81 sem flag deveria exit 78, foi $rc81"

echo "PASS sc134-awx-api-cross-vm-dry-run"
