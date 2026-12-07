# Runbook — T1282 launch AWX API cross-VM (web `.82` → AWX `:18500` `.81`)

**Estado:** implementado (scripts + dry-run). Validação live sob trap no lab.  
**Escopo:** reachability `AWX_BASE_URL` dual-VM. Não substitui egress RB5009 nem callback T1278.

## Decisão de transporte

| Opção | Status |
|-------|--------|
| Tunnel SSH ad-hoc `.82`→`127.0.0.1:18500` na `.81` | **Legado** — não reprodutível |
| Publish AWX em `0.0.0.0:18500` | **Rejeitada** |
| Publish web `3443` no host | **Rejeitada** (T1278) |
| **Rede-D (T1282)** underlay `/32` tagged + DNAT loopback na `.81` + DOCKER-USER na `.82` | **Adotada** |

Só TCP **18500**. Origem launch: **somente** underlay `.82/32`. AWX Compose permanece `127.0.0.1:18500` na `.81`.
Apply na `.81` liga temporariamente `net.ipv4.conf.all.route_localnet=1` (necessário para DNAT → loopback); o `remove` restaura o valor prévio.

## Componentes

| Artefato | Papel |
|----------|--------|
| `deploy/host-firewall/sc134-awx-api-cross-vm.sh` | apply/remove/status modos `82` e `81` (`netops-sc134-awx:*`) |
| `deploy/host-firewall/sc134-dual-vm.sh` | orquestra egress + callback + awx-api (ordem apply/remove) |
| `deploy/host-firewall/tests/sc134-awx-api-cross-vm-dry-run.sh` | selftest/dry-run sem kernel |

## Pré-requisitos

1. AWX Lab na `.81` com `docker-compose.awx-lab.yml` — bind **127.0.0.1:18500** (sem wildcard).
2. Web na `.82` com `AWX_BASE_URL` apontando para underlay `.81:18500` (`.env` principal do Compose, **não** versionado).
3. `AWX_TOKEN` runtime (OpenBao/env) — nunca no git.
4. Callback T1278 aplicado quando ensaio exigir callback + launch na mesma sessão.

## Gate apply

```bash
# .82 — egress DOCKER-USER
sudo NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 \
  bash deploy/host-firewall/sc134-awx-api-cross-vm.sh apply 82

# .81 — DNAT + INPUT (local ou via sc134-dual-vm.sh)
sudo NETOPS_SC134_AWX_API_CROSS_VM_APPLY=1 \
  bash deploy/host-firewall/sc134-awx-api-cross-vm.sh apply 81
```

Orquestrador completo (lab):

```bash
sudo NETOPS_SC134_ALLOWLIST_APPLY=1 \
  bash deploy/host-firewall/sc134-dual-vm.sh apply
```

## Trap (obrigatório)

```bash
sudo bash deploy/host-firewall/sc134-dual-vm.sh remove
# ou, por camada:
sudo bash deploy/host-firewall/sc134-awx-api-cross-vm.sh remove 82
sudo bash deploy/host-firewall/sc134-awx-api-cross-vm.sh remove 81
```

Tags a zerar: `netops-sc134-awx:dnat`, `:permite`, `:nega` (distintas de `netops-sc134-cbx:*` e `netops-sc134-w:*`).

## Dry-run / selftest (sem iptables)

```bash
bash deploy/host-firewall/sc134-awx-api-cross-vm.sh selftest
bash deploy/host-firewall/sc134-awx-api-cross-vm.sh dry-run 82
bash deploy/host-firewall/sc134-awx-api-cross-vm.sh dry-run 81
bash deploy/host-firewall/tests/sc134-awx-api-cross-vm-dry-run.sh
```

## Evidência

Stubs em `docs/ops/evidence/` — sem IP underlay, token, URL com credencial ou dump.
