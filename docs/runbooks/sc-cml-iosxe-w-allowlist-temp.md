# Allowlist temporária — SC-CML-IOSXE-W (nó IOS-XE, SSH WRITE AWX)

**Gate**: `SC-CML-IOSXE-W` · **F2** VLAN lab IOS-XE CML  
**Host apply (iptables)**: `netops-e2e-lab` (`.81`) — executor AWX Lab → nó  
**Orquestração / cofre**: `lab-a` (`.82`) — web, sessão API, pré/pós-check RO  
**Lab topologia**: `netops-cml-free` (`.85`) — **≠** destino SSH de mutação  
**Estado (2026-09-22)**: **prep dry-run** · **AWX Lab `.81`**: ver §8 (**PENDING_AWX_LAB** se API down)  
**Tip prep F2**: `e95f001` · **Nenhum apply neste artefato.**

> **SC-CML-IOSXE-W ≠ SC-CML-IOSXE-R** (RO worker `.82`) **≠ SC-134 / SC-134-R / SC-FTG-R.**  
> Escrita VLAN via AWX `.81` + alias WRITE distinto. Zero reutilizar tags RO ou RouterOS.

---

## 1. Objetivo

Durante a sessão **SC-CML-IOSXE-W**, após PM + alias WRITE + playbook HW homologado,
permitir **somente** no host **`.81`**:

| Origem | Destino | Porta | Protocolo |
|--------|---------|-------|-----------|
| Containers AWX Lab (bridge edge) | Host **exato** do nó IOS-XE (`iosxe-ro` / sucessor) | **22** | TCP SSH |

Proibido: CIDR amplo (incl. `172.20.85.0/24` como destino de regra), `0.0.0.0/0`, HTTPS
443 “por comodidade” neste gate, controller `.85` como destino de mutação VLAN, overlap
com `netops-cml-iosxe-r:*` ou `netops-sc134*` na mesma janela.

**Worker `.82`:** pré/pós-check RO — **não** abrir egress SSH `:22` para mutação VLAN neste gate
(use `sc-cml-iosxe-r-allowlist.sh` **somente** em sessões RO separadas).

---

## 2. Camadas (distintas)

| Camada | Mecanismo | VM |
|--------|-----------|-----|
| **L1 host AWX→nó** | `deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh` | `.81` |
| **Launch produto → AWX** | `sc134-awx-api-cross-vm.sh` + callback T1278 (tags **`netops-sc134-awx:*` / `netops-sc134-cbx:*`**) | `.82` + `.81` |
| **App autorização destino** | Sessão API escrita + catálogo / `extra_vars` runtime — **sem** IP em git | `.82` |

Allowlist SSH WRITE na `.81` **não substitui** controles T1282/T1278 quando o launch passar
pela web NetOps em `.82`.

Referência dual-VM SC-134 (mecânica, gates diferentes):  
`docs/runbooks/sc134-allowlist-dual-vm-proposta.md` · `deploy/host-firewall/sc134-dual-vm.sh`

---

## 3. Tags iptables (exclusivas)

Prefixo de sessão: **`netops-cml-iosxe-w:`**

| Prefixo (não usar neste gate) | Tags SC-CML-IOSXE-W |
|-------------------------------|---------------------|
| `netops-sc134-w:*` | `netops-cml-iosxe-w:permite-22` |
| `netops-sc134-awx:*` | `netops-cml-iosxe-w:nega-outros` |
| `netops-sc134-cbx:*` | `netops-cml-iosxe-w:host-permite-22` |
| `netops-cml-iosxe-r:*` | `netops-cml-iosxe-w:host-nega-outros` |

Verificação pós-cleanup: contagem **0** para `netops-cml-iosxe-w:` em `DOCKER-USER` e `INPUT` na `.81`;
tags `netops-sc134*` e `netops-cml-iosxe-r:*` permanecem inalteradas (não remover na mesma operação).

---

## 4. Pré-condições (bloquear apply se falhar)

1. **SC-CML-IOSXE-R** `pass` (`b038-f1-cml-iosxe-20260922.md` ou sucessor).
2. Alias **`cml-iosxe-lab-write`** provisionado — **PENDING_WRITE_CREDENTIAL** bloqueia launch.
3. Playbook **HW** nó real homologado (≠ simulador HTTP `:8490`).
4. Faixa VLAN **3100–3110** no plano (D-CML-06).
5. Sem overlap janela: SC-134 WRITE, SC-FTG-R autenticado, allowlist RO re-aplicada.
6. Decisão PM **nomeada** allowlist F2 (distinta de SC-CML-IOSXE-R).
7. **AWX Lab `.81` saudável** — `127.0.0.1:18500/api/v2/ping/` (ver §8).
8. Rota `.81` → gestão nó `/32` validada fora do Git.

Enquanto **PENDING_AWX_LAB**: apenas `selftest`, `dry-run`, `trap-plan`, `status` (sem `apply`).

---

## 5. Script host — uso (dry-run default)

Arquivo: `deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh` (**executar na `.81`**)

```bash
# Preparação / prova (Agent D — esta sessão)
bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh selftest
bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh dry-run
bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh trap-plan
bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh status

# Apply (NÃO executar sem PM + AWX up + trap — fora desta sessão)
# export NETOPS_CML_IOSXE_DEST_HOST='<host-exact-ou-ipv4>'
# sudo NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1 bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh prepare
# sudo NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1 bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh apply
# sudo bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh remove
```

Guarda apply: **`NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1`** (distinto de `NETOPS_CML_IOSXE_R_ALLOWLIST_APPLY`
e de `NETOPS_SC134_ALLOWLIST_APPLY`).

Sessão local (sem IP em stdout): `/run/netops/cml-iosxe-w-81/`.

---

## 6. Caminho `.82` → `.81` AWX (launch)

Documentação canônica:

| Item | Referência |
|------|------------|
| Operação AWX Lab | `docs/runbooks/awx-lab-operacao.md` |
| API cross-VM T1282 | `deploy/host-firewall/sc134-awx-api-cross-vm.sh` · tags `netops-sc134-awx:*` |
| Callback T1278 | `deploy/host-firewall/sc134-callback-cross-vm.sh` · tags `netops-sc134-cbx:*` |
| Orquestrador SC-134 | `deploy/host-firewall/sc134-dual-vm.sh` |

Comportamento esperado (lab homologado):

- AWX API publicada **somente** `127.0.0.1:18500` na `.81`.
- Web `.82` alcança API via underlay + regras T1282 (sem bind `0.0.0.0:18500`).
- **Não** publicar `3443` no host; callback via DNAT no `.82`.

Este caminho é **independente** das tags `netops-cml-iosxe-w:*` (SSH executor → nó).

---

## 7. TTL, trap e verificação

| Item | Regra |
|------|--------|
| TTL sugerido | Máx. **4 h** UTC ou fim do ensaio F2 |
| Trap | `trap-plan` + `remove` na `.81` + cleanup T1282/T1278 **se** aplicados |
| Sucesso | tags `netops-cml-iosxe-w:*` = **0** · sessão API revogada |
| Falha / interrupt | Idem — fail-closed |

```bash
bash deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh trap-plan
# operador registra trap EXIT/INT/TERM conforme checklist F2 §5
```

Evidência sanitizada: `allowlist_status=removed` · `cleanup_confirmed=sim` · contagens numéricas only.

---

## 8. AWX Lab `.81` — saúde (Agent D · 2026-09-22)

| Check | Resultado factual |
|-------|-------------------|
| ICMP `.82` → `.81` | **OK** (0% loss) |
| TCP underlay `.82` → `:18500` | **closed/filtered** (esperado — bind loopback) |
| SSH `.81` hostname | `netops-e2e-lab` |
| `ss` listen `:18500` na `.81` | **não** |
| `curl 127.0.0.1:18500/api/v2/ping/` na `.81` | **falha conexão** |
| `docker compose -f docker-compose.awx-lab.yml ps` | **não avaliável** — variáveis obrigatórias ausentes em `awx-lab/.env` (tokens lab não versionados) |
| Containers Docker genéricos | 2 containers up (nomes efêmeros — **≠** stack AWX Lab confirmada) |

**Status integração F2:** **`PENDING_AWX_LAB`** — subir stack conforme `awx-lab-operacao.md` antes de launch HW.

---

## 9. Abortos

- Apply com AWX down ou credencial WRITE ausente
- Misturar tags RO / SC-134 na mesma operação de cleanup
- Regra destino ≠ `/32:22`
- Segredo ou IP sensível em evidência/git
- `status` pós-cleanup ≠ 0 tags `netops-cml-iosxe-w:*`

---

## 10. Referências

- `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md`
- `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md` (RO — **≠** WRITE)
- `docs/ops/evidence/f2-cml-iosxe-preflight-20260922.md`
- `deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh` (padrão mecânico — host `.82` / RO)
