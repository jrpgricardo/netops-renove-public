# Runbook operador — sessão RO SC-FTG-R (FortiGate)

**Incremento**: `0047-lab-fortios-leitura` · **Gate**: **SC-FTG-R**  
**Tasks**: T1336 (este runbook) · T1337 (evidência PENDING) · T1340+ (execução)  
**Spec**: `specs/0047-lab-fortios-leitura/spec.md`  
**Checklist**: `specs/0047-lab-fortios-leitura/checklists/sc-ftg-r-leitura.md`  
**Preflight**: `docs/runbooks/f1-readiness-checklist-cml-forti.md`  
**Preflight automação (dry-run)**: `scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R`  
**Template evidência**: `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md`  
**Stub**: `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md`

> **SC-FTG-R ≠ SC-134 / SC-134-R / SC-119 / SC-CML-R.** Somente leitura.  
> **FortiGate appliance ≠ controller CML ≠ nó IOS-XE.**  
> Sessão RO **bloqueada até alias** `fortigate-lab-ro`. **Não** inventar VDOM/inventário/licença.

---

## VMs desta operação

| Papel | Hostname | Nota |
|-------|----------|------|
| NetOps (validate/cofre) | `lab-a` e/ou `netops-e2e-lab` | **D-F-04** — decidir na sessão |
| Lab Forti | `netops-fortigate-lab` | **Appliance FortiOS** — sem SSH `ubuntu@`, sem OpenBao/Compose/Git locais |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | **Não** copiar endereços para evidência |

**Proibidas nesta operação**: I/O autenticado CML na mesma sessão; produção; apply nftables sem
decisão nomeada; AWX execute; SC-134 WRITE RouterOS.

**Serialização**: não executar I/O autenticado SC-FTG-R e SC-CML-R em paralelo.

---

## 1. Pré-requisitos (não iniciar I/O sem todos)

1. Spec 0047 formal lida; checklist §A (D-F-02 + alias + D-F-04).  
2. Alias `fortigate-lab-ro` (`api_token` **RO**) criado no OpenBao da VM Linux — valor só na UI.  
3. Operador com `device.validate` + `device.host_identity.confirm`.  
4. Canal de evidência sanitizada.  
5. Sem overlap SC-134 WRITE / SC-CML-R autenticado.  
6. **Preflight automação** (metadados, fail-closed, default dry-run) — ver §1.1.

**Proibido no pré-voo**: colar token; inventar VDOM; cofre na `.86`; F2; auto-apply allowlist.

### 1.1 Preflight automação (`scripts/f1/`)

Antes de I/O autenticado, validar metadados **sem** sessão real na appliance:

```bash
bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R status
bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R prepare
bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R verify
bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R dry-run
bash scripts/f1/f1-ro-preflight.sh --gate SC-FTG-R remove
```

| Regra | Comportamento |
|-------|----------------|
| Default | dry-run — `iptables_touched=false` |
| Fail-closed | alias / destino / fingerprint **metadata** ausentes → exit ≠ 0 |
| Saída | nunca host/IP/token/FP completo |
| `apply` | só com `--apply` **e** `NETOPS_F1_ALLOW_APPLY=1`; recusa se `PENDING_AUTH`; mesmo `READY` mantém `PROPOSED` |

Testes sintéticos: `bash scripts/f1/tests/test-f1-ro-preflight-dry-run.sh`.

---

## 2. Passos operacionais (leitura)

1. Cadastrar device lab: vendor/platform `fortinet` / `fortios`.  
2. Vincular alias `fortigate-lab-ro`.  
3. Validate → se `host_identity_pending`, **confirm** fingerprint TLS (política local; sem FP completo no git).  
4. Re-validate até `validate_success` (`GET …/monitor/system/status`).  
5. Discovery sanitizada — hostname/model/version; sem dump config/policy.  
6. Evidência datada; `mutation_observed=não`; `sod_policy=N/A`.

## 3. Allowlist

Default: **PROPOSED** ou `not_required`. Apply só com decisão PM **nomeada** + trap +
`cleanup_confirmed`. Sem CIDR amplo.

## 4. Abortar

Produção; FP divergente; TOFU; mutação policy/config; token no git; SSH `ubuntu@`;
WRITE no alias RO; overlap CML autenticado / SC-134 WRITE; pedido SC-119.

## 5. Evidência

| Antes da sessão | Durante / depois |
|-----------------|------------------|
| Stub `PENDING_AUTH` | Copiar template → `b038-f1-forti-YYYYMMDD.md` |
| `operational_state=readiness` / `credential_pending` | Terminal: `validate_success` + cleanup se couber |

**Não** alterar o stub para `pass` sem sessão real documentada.

## 6. Referências

- `specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`  
- `specs/f1-lab-readiness-common/evidence-model-sanitized.md`  
- `scripts/f1/README.md` — preflight dry-run fail-closed  
- `docs/runbooks/instalacao-fortigate-lab-planejamento.md`  
- `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md`  
- `docs/runbooks/f1-formulario-abertura-cml-forti.md`  
- ADRs 0016, 0019, 0020, 0021, 0034, 0036
