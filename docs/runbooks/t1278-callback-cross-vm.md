# Runbook — T1278 callback mTLS cross-VM (AWX `.81` → web:3443 `.82`)

**Estado:** implementado e validado em lab (2026-09-18).  
**Escopo:** só transporte/callback. Não cobre WRITE, RB5009, SC-134 3+1.

## Decisão de transporte

| Opção | Status |
|-------|--------|
| Rede-A (same-host LAB→EDGE / T1028) | Mantida para stacks co-localizados (W3/SC-133) |
| Rede-B (Compose `ports: 3443`) | **Rejeitada** |
| **Rede-C (T1278)** DNAT underlay `/32` → IP edge do `web` + `DOCKER-USER` tagged | **Adotada** para dual-VM |

Não publica 3443 no host. Sem acesso inverso (`.82`→`.81`). Só TCP 3443.

## Componentes

| Artefato | Papel |
|----------|--------|
| `deploy/host-firewall/sc134-callback-cross-vm.sh` | apply/remove/status DNAT+DOCKER-USER (`netops-sc134-cbx:*`) no **`.82`** |
| `deploy/compose/docker-compose.awx-lab-dual-vm-callback.yml` | `extra_hosts: web=<underlay .82>` + `AWX_LAB_CALLBACK_URL` |
| `deploy/compose/tests/t1278-callback-cross-vm.sh` | validação live + trap |
| `sc134-dual-vm.sh` | orquestra callback cross-VM no `.82` (não T1028 na `.81`) |

## Pré-requisitos

1. Web saudável no `.82` com mTLS em `3443` **interno** (sem `ports`).
2. `AWX_CALLBACK_CLAIM_AUDIENCE` preenchida no `.env` do web (≠ `CLAIM_AUDIENCE`).
3. `service_identity` `awx-lab` com `awx.callback` e fingerprint do leaf.
4. PKI: leaf `awx-lab` na `.81` encadeia na CA confiada pelo web; **dono `10101:10101`** no host (sem copiar `.env`).
5. No `awx-lab/.env` da `.81`: `NETOPS_DEV_A_UNDERLAY_IP` + `AWX_LAB_CALLBACK_URL=https://web:3443/api/internal/automacao/awx/callback`.

## Apply / trap

```bash
# .82
sudo NETOPS_SC134_CALLBACK_CROSS_VM_APPLY=1 \
  bash deploy/host-firewall/sc134-callback-cross-vm.sh apply

# cleanup obrigatório
sudo bash deploy/host-firewall/sc134-callback-cross-vm.sh remove
```

Validação ponta a ponta:

```bash
bash deploy/compose/tests/t1278-callback-cross-vm.sh
```

## Evidência

`docs/ops/evidence/t1278-callback-cross-vm-*.md` — sem IP, token, claim ou dump.
