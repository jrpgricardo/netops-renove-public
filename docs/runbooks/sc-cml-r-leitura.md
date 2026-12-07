# Runbook operador — sessão RO SC-CML-R (CML / IOS-XE)

**Incremento**: `0046-lab-cml-iosxe-leitura` · **Gate**: **SC-CML-R**  
**Tasks**: T1306 (este runbook) · T1307 (evidência PENDING) · T1310+ (execução)  
**Spec**: `specs/0046-lab-cml-iosxe-leitura/spec.md`  
**Checklist**: `specs/0046-lab-cml-iosxe-leitura/checklists/sc-cml-r-leitura.md`  
**Checklist nó IOS-XE (prep)**: `docs/runbooks/sc-cml-r-iosxe-node-checklist.md`  
**Preflight**: `docs/runbooks/f1-readiness-checklist-cml-forti.md`  
**Preflight automação (dry-run)**: `scripts/f1/f1-ro-preflight.sh --gate SC-CML-R`  
**Template evidência**: `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md`  
**Stub**: `docs/ops/evidence/sc-cml-r-leitura-PENDING.md`

> **SC-CML-R ≠ SC-134 / SC-134-R / SC-119 / SC-FTG-R.** Somente leitura.  
> **Controller CML ≠ nó IOS-XE ≠ FortiGate appliance.**  
> Sessão RO **bloqueada até alias** no OpenBao. **Não** inventar licença/topologia/inventário.

---

## VMs desta operação

| Papel | Hostname | Nota |
|-------|----------|------|
| NetOps (validate/cofre) | `lab-a` e/ou `netops-e2e-lab` | Declarar na sessão; cofre **nunca** no controller como substituto de OpenBao NetOps |
| Lab CML | `netops-cml-free` | Controller Linux CML — **≠** nó IOS-XE |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | **Não** copiar endereços para evidência |

**Proibidas nesta operação (salvo escopo explícito noutro gate)**: `netops-fortigate-lab` I/O
autenticado na mesma sessão; produção; apply nftables sem decisão nomeada; AWX execute;
SC-134 WRITE RouterOS.

**Serialização**: não executar I/O autenticado SC-CML-R e SC-FTG-R em paralelo.

---

## 1. Pré-requisitos (não iniciar I/O sem todos)

1. Spec 0046 formal lida; checklist §A (D-CML-02 + alias).  
2. Escopo PM do sub-alvo: `controller` \| `iosxe_node` \| `both`.  
3. Alias RO criado no cofre NetOps (UI) — **sem** colar valor em chat/git.  
4. Operador com `device.validate` + `device.host_identity.confirm` (e create se cadastro).  
5. Canal de evidência sanitizada acordado.  
6. Nenhum overlap com SC-134 WRITE ou sessão Forti autenticada.  
7. **Preflight automação** (metadados, fail-closed, default dry-run) — ver §1.1.

**Proibido no pré-voo**: inventar labs/nós/licença; JWT em ticket; auto-apply allowlist; F2.

### 1.1 Preflight automação (`scripts/f1/`)

Antes de I/O autenticado, o operador pode validar metadados **sem** sessão real:

```bash
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R status
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R prepare   # stub PENDING_AUTH se sem fixture
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R verify    # falha se alias/destino/FP ausentes
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R dry-run
bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R remove
```

| Regra | Comportamento |
|-------|----------------|
| Default | dry-run — `iptables_touched=false` |
| Fail-closed | alias / destino / fingerprint **metadata** ausentes → exit ≠ 0 |
| Saída | nunca host/IP/token/FP completo |
| `apply` | só com `--apply` **e** `NETOPS_F1_ALLOW_APPLY=1`; recusa se `PENDING_AUTH`; mesmo `READY` mantém allowlist `PROPOSED` (stub — allowlist real exige decisão PM + `deploy/host-firewall/`) |

Testes sintéticos: `bash scripts/f1/tests/test-f1-ro-preflight-dry-run.sh`.

---

## 2. Passos — nó IOS-XE (quando no escopo)

Checklist detalhado (prep / T1320 pin offline): `docs/runbooks/sc-cml-r-iosxe-node-checklist.md`.

1. Cadastrar device lab: vendor/platform `cisco` / `ios-xe`; tags de leitura; `cml_sub_alvo=iosxe_node` (ou `both`).  
2. Vincular alias `cml-iosxe-lab-ro` (`ssh_password` ou `ssh_key`).  
3. **Antes** do validate autenticado: obter pin SSH por procedimento offline / observação handshake
   sem auth (`iosxe.py` **não** observa FP in-band sem pin) → `host_identity.confirm` (T1320).  
4. Validate com pin confirmado até `validate_success`.  
5. Discovery (`show version` via worker) — sanitizar; sem config write.  
6. Preencher evidência datada; `mutation_observed=não`; cleanup allowlist se houver.

## 3. Passos — controller CML (quando no escopo)

1. Documentar alias `cml-controller-ro` e método JWT sessão (authenticate → Bearer).  
2. Inventário RO apenas (labs/imagens/licensing conforme escopo) — **sem** start/stop.  
3. Se nó fora do escopo: `discovery_partial` + nota; `cml_sub_alvo=controller`.  
4. **Nunca** versionar JWT completo.  
5. Controller **não** é device de VLAN Inc 2.

## 4. Allowlist

Default: **PROPOSED** ou `not_required`. Apply só com decisão PM **nomeada** + trap +
`cleanup_confirmed`. Sem CIDR amplo.

## 5. Abortar

Produção; FP divergente; TOFU; mutação CML; segredo no git; overlap WRITE/Forti autenticado;
credencial RO usada para escrita; pedido SC-119.

## 6. Evidência

| Antes da sessão | Durante / depois |
|-----------------|------------------|
| Stub `PENDING_AUTH` | Copiar template → `b038-f1-cml-YYYYMMDD.md` |
| `operational_state=readiness` / `credential_pending` | Terminal: `validate_success` + cleanup se couber |

**Não** alterar o stub para `pass` sem sessão real documentada.

## 7. Referências

- `specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`  
- `specs/f1-lab-readiness-common/evidence-model-sanitized.md`  
- `scripts/f1/README.md` — preflight dry-run fail-closed  
- `docs/runbooks/instalacao-cml-free-planejamento.md`  
- `docs/runbooks/f1-formulario-abertura-cml-forti.md`  
- ADRs 0016, 0019, 0020, 0021, 0034, 0036
