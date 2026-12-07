#!/usr/bin/env bash
# Calcula o SHA-256 de cada playbook homologado do laboratório AWX (ADR-0034
# `content_hash`). Determinístico: mesmo conteúdo → mesmo hash, sempre.
#
# Uso:
#   ./hash_playbooks.sh              imprime "<sha256>  <arquivo>" por playbook
#   ./hash_playbooks.sh --check      confere contra CONTENT_HASHES.md e falha
#                                     (exit 1) se algum hash não bater ou
#                                     ainda estiver PENDING_COMPUTE
#
# Não escreve em CONTENT_HASHES.md automaticamente — a atualização do
# catálogo (`automation_playbook.content_hash`) é ato deliberado de quem
# homologa (`admin_plataforma`, D-6-07 A), não efeito colateral de script.
set -euo pipefail
cd "$(dirname "$0")"

PLAYBOOKS=(
  lab_iosxe_vlan.yml
  lab_fortios_fw_policy.yml
  rollback_iosxe_vlan.yml
  rollback_fortios_fw_policy.yml
  lab_routeros_bridge_vlan.yml
  rollback_routeros_bridge_vlan.yml
  lab_routeros_bridge_vlan_hw.yml
  rollback_routeros_bridge_vlan_hw.yml
  lab_cml_iosxe_vlan.yml
  rollback_cml_iosxe_vlan.yml
  lab_fortios_address_object.yml
  rollback_fortios_address_object.yml
  lab_fortios_address_object_hw.yml
  rollback_fortios_address_object_hw.yml
)

sha256_de() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

if [[ "${1:-}" == "--check" ]]; then
  ok=1
  for f in "${PLAYBOOKS[@]}"; do
    calculado="$(sha256_de "$f")"
    registrado="$(grep -F "$f" CONTENT_HASHES.md | grep -oE '[0-9a-f]{64}|PENDING_COMPUTE' || true)"
    if [[ "$registrado" == "PENDING_COMPUTE" || -z "$registrado" ]]; then
      echo "PENDENTE  $f  (CONTENT_HASHES.md ainda não tem o hash real)" >&2
      ok=0
      continue
    fi
    if [[ "$calculado" != "$registrado" ]]; then
      echo "DIVERGENTE  $f  calculado=$calculado registrado=$registrado" >&2
      ok=0
      continue
    fi
    echo "OK  $f  $calculado"
  done
  exit $((1 - ok))
fi

for f in "${PLAYBOOKS[@]}"; do
  printf '%s  %s\n' "$(sha256_de "$f")" "$f"
done
