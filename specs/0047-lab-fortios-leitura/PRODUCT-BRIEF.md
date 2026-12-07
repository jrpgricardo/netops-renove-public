# Product Brief — Incremento 0047 · FortiOS lab leitura (`.86`)

**Status**: ✅ **SC-FTG-R PASS** (F1) · F2 Address Object código/sim **`DEV_READY_PENDING_LIVE_PREREQUISITES`** · live **`PENDING_RO_CREDENTIAL_RESEED`** + **`PENDING_SOD_EXECUTOR`** + janela  
**Gate leitura**: **SC-FTG-R** (definição: [`specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`](../f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md))  
**Gate escrita**: **SC-FTG-W** — FR address_object · evidência `f2-fortigate-address-object-dev-readiness-20260925.md` · **sem** sessão live enquanto pré-voo falhar  
**Backlog**: **B-038** · Appliance — sem SSH Ubuntu / sem OpenBao na `.86`  
**Data**: 2026-09-20 · **Atualizado**: 2026-09-25 · **Branch**: `main` (lab)

---

## 1. Problema

Provar validate + discovery **RO** FortiGate-VM via stack NetOps em VM Linux (`.82`/`.81`), com
`api_token` RO, TLS pinado e envelope sanitizado do worker `fortios.py` — **sem** mutar
policy/config na appliance.

**FortiGate appliance ≠ controller CML ≠ nó IOS-XE** (estes últimos são incremento **0046**).

---

## 2. User stories (F1)

### US1 — Fronteira appliance vs Linux (P0)

Como **operador**, quero documentação e evidência que deixem claro que `.86` é FortiOS, não host de Compose/Git/cofre.

**AC**: `lab_vm=netops-fortigate-lab`; cofre só em `vm_netops`; abort se SSH `ubuntu@`.

### US2 — Validate monitor/status RO (P0)

Como **engenheiro**, quero GET monitor/status com Bearer via secret-bridge e fingerprint TLS confirmado.

**AC**: `validate_success`; `host_identity_untrusted` → aborto, não TOFU. Sessão **bloqueada até alias** `fortigate-lab-ro`.

### US3 — Discovery sanitizada (P0)

Como **gestor**, quero hostname/model/version na evidência sem token, dump config ou serial proibido.

**AC**: alinhado ADR-0016 / sanitização worker.

---

## 3. In / Out of scope

| In (F1) | Out (F1) |
|---------|----------|
| Spec/plan/tasks/contracts/checklists/runbook | Policy/interface write (**F2**) |
| SC-FTG-R + checklist F1 | SC-134*, SC-119, inventário VDOM inventado |
| Alias `fortigate-lab-ro` (quando auth + cofre) | Instalar stack na `.86` |
| Evidência stub PENDING | SSH `ubuntu@` à appliance |
| Paralelismo de **código** com 0046 | I/O autenticado paralelo com SC-CML-R |

---

## 4. Estado operacional (2026-09-25 — factual)

| Item | Estado |
|------|--------|
| Alias RO `fortigate-lab-ro` | Metadata **ativa**; cofre operacional pode estar 404 → **`PENDING_RO_CREDENTIAL_RESEED`** |
| Alias WRITE `fortigate-lab-write` | Metadata **PASS** (não vinculada a device até sessão) |
| SC-FTG-R | **PASS** (`b038-f1-forti-20260921.md`) |
| F2 Address Object (código/sim/HW) | **`DEV_READY_PENDING_LIVE_PREREQUISITES`** |
| Live SC-FTG-W | Bloqueada: RO reseed · SoD executor · janela (revalidar no pré-voo) · T1407 |
| T1422 hash PG | **DONE** (`b677f24` / `ff0eee6`) — fora da lista de bloqueio live desde 2026-09-28 |
| VDOM / policy / NAT / rota / interface | **Fora** do path address_object |
| D-F-04 | Cofre/UI só em `.82`/`.81` — **nunca** na `.86` |

Correção 2026-09-28: a célula de live deixou de listar T1422. RO, SoD, janela e T1407 permanecem `EXTERNAL_DEFERRED`. O pré-voo de 2026-09-25 não foi reexecutado.

---

## 5. Referências

- [`spec.md`](./spec.md) · [`plan.md`](./plan.md) · [`tasks.md`](./tasks.md)  
- [`../f1-lab-readiness-common/`](../f1-lab-readiness-common/)  
- `docs/runbooks/sc-ftg-r-leitura.md` · `docs/runbooks/sc-ftg-w-f2-prep-checklist.md`  
- `docs/ops/evidence/f2-fortigate-address-object-dev-readiness-20260925.md`  
- `docs/reports/2026-09-25-sdd-reconciliation-campanha.md`  
- ADRs 0016 / 0019 / 0020 / 0021 / 0034 / 0036  
- Parceiro paralelo: [`0046-lab-cml-iosxe-leitura`](../0046-lab-cml-iosxe-leitura/)
