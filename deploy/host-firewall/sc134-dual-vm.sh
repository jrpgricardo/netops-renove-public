#!/usr/bin/env bash
# SC-134 · Orquestrador dual-VM (T1272/T1278/T1282) — Autonomia de Laboratório.
# Camadas:
#   .82 egress /32:443  (worker RO)
#   .81 egress /32:443  (AWX WRITE) — via SSH Host netops-e2e-lab
#   .82 callback cross-VM: underlay .81/32 → web:3443 (DNAT+DOCKER-USER; T1278)
#       — NÃO usa T1028 same-host LAB→EDGE na .81 (sem web co-localizado)
#   .82→.81 AWX API: underlay .81/32:18500 (DOCKER-USER .82 + DNAT/INPUT .81; T1282)
#
# Uso (em .82):
#   bash deploy/host-firewall/sc134-dual-vm.sh selftest
#   bash deploy/host-firewall/sc134-dual-vm.sh dry-run
#   bash deploy/host-firewall/sc134-dual-vm.sh trap-plan
#   sudo NETOPS_SC134_ALLOWLIST_APPLY=1 bash deploy/host-firewall/sc134-dual-vm.sh apply
#   sudo bash deploy/host-firewall/sc134-dual-vm.sh remove
#   sudo bash deploy/host-firewall/sc134-dual-vm.sh status
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
EGRESS="$ROOT/sc134-write-egress.sh"
CALLBACK_XVM="$ROOT/sc134-callback-cross-vm.sh"
AWX_API_XVM="$ROOT/sc134-awx-api-cross-vm.sh"
REMOTE_HOST="${NETOPS_SC134_REMOTE_E2E:-netops-e2e-lab}"
REMOTE_REPO="${NETOPS_SC134_REMOTE_REPO:-/opt/netops/e2e-lab}"
acao="${1:-}"

die() { echo "ERRO: $*" >&2; exit 1; }

ssh_e2e() {
  ssh -o BatchMode=yes -o ConnectTimeout=15 "$REMOTE_HOST" "$@"
}

selftest() {
  bash "$EGRESS" selftest
  bash "$CALLBACK_XVM" selftest
  bash "$AWX_API_XVM" selftest
  echo "SELFTEST_OK dual-vm iptables_touched=false"
}

dry_run() {
  echo "=== SC-134 dual-VM dry-run (NÃO aplica) ==="
  echo "politica=Autonomia_de_Laboratorio D-C-02=autorizado_lab"
  echo
  bash "$EGRESS" dry-run 82
  echo
  bash "$EGRESS" dry-run 81
  echo
  bash "$CALLBACK_XVM" dry-run
  echo
  bash "$AWX_API_XVM" dry-run 82
  echo
  bash "$AWX_API_XVM" dry-run 81
  echo
  echo "DUAL_DRY_RUN_OK would_apply=false iptables_touched=false"
  echo "ack: allowlist em uma VM só = inválido"
}

trap_plan() {
  cat <<'EOF'
=== trap dual-VM (sucesso / falha / interrupt) ===
1. (remoto .81) sc134-awx-api-cross-vm.sh remove 81  # tags netops-sc134-awx:* (DNAT+INPUT)
2. (remoto .81) sc134-write-egress.sh remove 81
3. sc134-awx-api-cross-vm.sh remove 82               # tags netops-sc134-awx:* (DOCKER-USER)
4. sc134-callback-cross-vm.sh remove                 # tags netops-sc134-cbx:*
5. sc134-write-egress.sh remove 82                   # tags netops-sc134-w:82-*
6. limpar env live/allowlist temporário se houver
7. revogar sessão API SC-134 se ativa (≠ B-037)
8. evidência apply/remove por camada, sem IP
TRAP_PLAN_OK
EOF
}

aplicar() {
  if [[ "${NETOPS_SC134_ALLOWLIST_APPLY:-}" != "1" ]]; then
    echo "BLOQUEADO: apply dual-VM — defina NETOPS_SC134_ALLOWLIST_APPLY=1 (lab + trap)."
    echo "iptables_touched=false"
    exit 78
  fi
  [[ "${EUID}" -eq 0 ]] || die "precisa de root (sudo) no orquestrador .82"

  echo "=== apply dual-VM SC-134 (Autonomia de Laboratório) ==="
  NETOPS_SC134_ALLOWLIST_APPLY=1 bash "$EGRESS" apply 82

  # Callback cross-VM no .82 (T1278) — antes do egress WRITE remoto
  NETOPS_SC134_CALLBACK_CROSS_VM_APPLY=1 bash "$CALLBACK_XVM" apply

  # Launch AWX API cross-VM no .82 (T1282)
  NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 bash "$AWX_API_XVM" apply 82

  # Sync mínimo dos scripts para .81 (sem .env)
  ssh_e2e "mkdir -p '$REMOTE_REPO/deploy/host-firewall'"
  scp -o BatchMode=yes -q "$EGRESS" "$AWX_API_XVM" \
    "${REMOTE_HOST}:${REMOTE_REPO}/deploy/host-firewall/"

  # shellcheck disable=SC2029
  ssh_e2e "sudo NETOPS_SC134_ALLOWLIST_APPLY=1 bash '$REMOTE_REPO/deploy/host-firewall/sc134-write-egress.sh' apply 81"
  # shellcheck disable=SC2029
  ssh_e2e "sudo NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 bash '$REMOTE_REPO/deploy/host-firewall/sc134-awx-api-cross-vm.sh' apply 81"

  echo "DUAL_APPLY_OK layers=egress.82,callback.cross-vm,awx-api.82,egress.81,awx-api.81"
}

remover() {
  [[ "${EUID}" -eq 0 ]] || die "precisa de root (sudo)"
  echo "=== remove dual-VM SC-134 (trap) ==="
  # shellcheck disable=SC2029
  ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-awx-api-cross-vm.sh' remove 81" 2>/dev/null || \
    ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-awx-api-cross-vm.sh' remove 81" || true
  # shellcheck disable=SC2029
  ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-write-egress.sh' remove 81" 2>/dev/null || \
    ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-write-egress.sh' remove 81" || true
  bash "$AWX_API_XVM" remove 82 || true
  bash "$CALLBACK_XVM" remove || true
  bash "$EGRESS" remove 82 || true
  echo "DUAL_REMOVE_OK"
}

status() {
  echo "=== status .82 egress ==="
  bash "$EGRESS" status 82 || true
  echo "=== status .82 callback cross-VM ==="
  bash "$CALLBACK_XVM" status || true
  echo "=== status .82 awx-api cross-VM ==="
  bash "$AWX_API_XVM" status 82 || true
  echo "=== status .81 egress (remoto) ==="
  # shellcheck disable=SC2029
  ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-write-egress.sh' status 81" 2>/dev/null || echo "egress.81 status indisponível"
  echo "=== status .81 awx-api (remoto) ==="
  # shellcheck disable=SC2029
  ssh_e2e "sudo bash '$REMOTE_REPO/deploy/host-firewall/sc134-awx-api-cross-vm.sh' status 81" 2>/dev/null || echo "awx-api.81 status indisponível"
}

case "$acao" in
  selftest) selftest ;;
  dry-run) dry_run ;;
  trap-plan) trap_plan ;;
  apply) aplicar ;;
  remove) remover ;;
  status) status ;;
  *)
    echo "uso: $0 selftest|dry-run|trap-plan|apply|remove|status" >&2
    exit 64
    ;;
esac
