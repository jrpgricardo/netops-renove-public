# Proposta — allowlist dual SC-134 (`.82` + `.81`)

**Estado:** scripts dry-run prontos; **apply temporário** no lab sob Autonomia de Laboratório  
**Gate:** SC-134 escrita · **D-C-02 Autorizado (lab)** pela Política de Autonomia de Laboratório.

Scripts: `deploy/host-firewall/sc134-dual-vm.sh`, `sc134-write-egress.sh`.  
Callback: `awx-lab-callback-allowlist.sh` (dry-run / apply com trap).

> Allowlist na **`.82` sozinha não protege** o caminho de escrita (Ansible no AWX `.81`).  
> Apply no lab: Autonomia de Laboratório + trap remove em **ambas** as VMs + callback `.81`  
> em **sucesso, falha e interrupt**. CIDR amplo / produção: **proibido**.

---

## Placeholders (offline — nunca commitados com valor real)

| Placeholder | Significado |
|-------------|-------------|
| `<RB5009_LAB_MGMT_HOST>` | Host exact de gerência HTTPS (cadastro device) |
| `<RB5009_LAB_MGMT_IP>` | IP underlay do box (só `/32` nas regras host) |
| `<NETOPS_DEV_A_UNDERLAY_IP>` | IP underlay `.82` (origem RO no RouterOS) |
| `<NETOPS_E2E_UNDERLAY_IP>` | IP underlay `.81` (origem WRITE no RouterOS) |

---

## Camada A — `lab-a` (`.82`)

| Camada | Regra mínima |
|--------|----------------|
| Tenant | `authorized_destination` `kind=host` exact `<RB5009_LAB_MGMT_HOST>` |
| App | `DEVICE_INSTALLATION_ALLOWLIST=<host exact>` (sem CIDR amplo) |
| Host FW | `destino <RB5009_LAB_MGMT_IP>/32 443` (sessão tagged) — cobre **worker** RO / pré-pós |
| Launch AWX API (T1282) | `sc134-awx-api-cross-vm.sh` modo **82**: DOCKER-USER egress edge → `<NETOPS_E2E_UNDERLAY_IP>/32:18500` (`netops-sc134-awx:*`). Web usa `AWX_BASE_URL` underlay (sem tunnel SSH) |
| Não abrir | 22, Winbox, HTTP, `0.0.0.0/0`, faixa bancada, publish 3443 |

**Quem usa:** web → OpenBao → **secret-bridge** → worker → HTTPS GET na RB5009.

**Verificar:** `status` before/after; SNAT = underlay `.82` (não bridge Docker).

## Camada B — `netops-e2e-lab` (`.81`)

| Camada | Regra mínima |
|--------|----------------|
| Host FW egress | `destino <RB5009_LAB_MGMT_IP>/32 443` (sessão tagged **própria**) — cobre **awx-lab-api** / Ansible WRITE |
| Callback | **Rede-C (T1278)** no `.82`: `sc134-callback-cross-vm.sh` DNAT underlay `.81/32`→web edge:3443 + ACCEPT/DROP tagged `netops-sc134-cbx:*`. **Não** T1028 same-host na `.81`. **Não** publish 3443 |
| Launch AWX API (T1282) | **Rede-D** no `.81`: `sc134-awx-api-cross-vm.sh` modo **81** — DNAT `<NETOPS_DEV_A_UNDERLAY_IP>/32`→`127.0.0.1:18500` + INPUT tagged `netops-sc134-awx:*`. Compose AWX **permanece** `127.0.0.1:18500` |
| Não abrir | publish 3443; bind AWX `0.0.0.0:18500`; CIDR amplo; persistir regras além da janela |

**Quem usa:** Ansible `uri` HTTPS WRITE; callback para web edge (`.82`).

**Verificar:** `status` before/after egress **e** callback; SNAT = underlay `.81`.

> Egress WRITE `.81`→RB5009 e callback `.81`→`:3443` são **dois** controles distintos.  
> Script de referência RO (só `.82`): `rb5009-ro-session.sh` — **não** cobre WRITE `.81`.

## Camada C — RouterOS (offline, operador)

| Conta | Origem |
|-------|--------|
| RO | somente `<NETOPS_DEV_A_UNDERLAY_IP>/32` |
| WRITE | somente `<NETOPS_E2E_UNDERLAY_IP>/32` |
| Serviço | preferir `www-ssl` / API só nesses `/32`; porta **443** |

## Trap (obrigatório — sucesso / falha / interrupt)

1. `sc134-awx-api-cross-vm.sh remove 81` (tags `netops-sc134-awx:*` na `.81`).  
2. Remover tags egress `.81`.  
3. `sc134-awx-api-cross-vm.sh remove 82` (tags `netops-sc134-awx:*` no `.82`).  
4. `sc134-callback-cross-vm.sh remove` no `.82` (tags `netops-sc134-cbx:*`).  
5. Remover tags egress `.82`.  
6. Limpar env allowlist temporário + recreate web se necessário.  
7. Revogar sessão API SC-134 se ainda ativa (≠ B-037).  
8. Evidência: apply+remove **por camada** (egress, callback, awx-api) — **sem** IPs no git.

Allowlist em **uma** VM só = **inválido** para SC-134.

## Relação com outras propostas

- Leitura SC-134-R (só `.82`): `fase-b-allowlist-propostas-rb5009-ro.md` — **não** substitui esta dual.  
- Callback genérico: `awx-lab-allowlist-proposta.md` / `isolamento-de-rede.md`.  
- Formulário / checklist: `sc134-formulario-autorizacao-operacional.md`, `checklist-sessao-sc-134.md`.
