# Product Brief — Incremento 0046 · Lab CML + IOS-XE leitura (`.85`)

**Status**: ✅ **F1 RO concluída** (controller + nó) · **F2 VLAN** concluída **somente** em `iosxe-l2-cand-lab` · `iosxe-ro-lab` permanece **`F2_UNSUPPORTED_ON_IOL`**  
**Gate leitura**: **SC-CML-R** (definição: [`specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`](../f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md))  
**Gate escrita VLAN**: **SC-CML-IOSXE-W** (L2 capable) — ver evidências F2 2026-09-23/24  
**Backlog**: **B-038** · **B-037-E3** **PENDING_OFFLINE** (2026-09-21)  
**Data**: 2026-09-20 · **Atualizado**: 2026-09-25 (T1329 — reconciliar brief com evidências PASS)

---

## 1. Problema

Validar, em lab declarado, o fluxo Inc 2 (cadastro → credencial RO → identidade → validate → discovery) para:

1. **Controller CML** — inventário RO via Product API (JWT), sem mutar topologias.  
2. **Nó IOS-XE** dentro do lab CML — alvo real do worker `iosxe.py` (`show version`).

O controller **não** substitui o nó como device de VLAN/automação.  
**Controller CML ≠ nó IOS-XE ≠ FortiGate appliance** (este último é incremento **0047**).

---

## 2. User stories (F1 — leitura)

### US1 — Distinção controller vs nó (P0)

Como **operador**, quero cadastros e evidências que separem controller CML de nó IOS-XE, para não confundir gates SC-CML-R com SC-134-R RouterOS nem com SC-FTG-R.

**AC**: tags/`cml_sub_alvo` na evidência; vendor/platform corretos no nó; checklist F1 satisfeito.  
**Estado 2026-09-25**: **PASS** (evidências F1 CML/IOS-XE).

### US2 — Validate + discovery RO nó IOS-XE (P0)

Como **engenheiro**, quero validate SSH com fingerprint pinado e discovery sanitizada, sem TOFU.

**AC**: estados até `validate_success`; campos proibidos ausentes; `mutation_observed=não`.  
**Estado 2026-09-25**: **PASS** no nó homologado; `iosxe-ro-lab` permanece leitura only / F2 unsupported.

### US3 — Inventário controller RO (P1)

Como **operador**, quero sessão JWT RO documentada para labs/imagens conforme escopo PM, sem start/stop de nós.

**AC**: evidência controller-only permitida com `discovery_partial` explícito se nó fora do escopo.  
**Estado 2026-09-25**: **PASS** (controller F1).

---

## 3. In / Out of scope

| In (F1) | Out (F1) |
|---------|----------|
| Spec/plan/tasks/contracts/checklists/runbook | Migração SQL / schema (salvo ADR futuro) |
| SC-CML-R evidência sanitizada | SC-134, SC-119 |
| Aliases RO no cofre (lab) | WRITE topologia CML genérica |
| Distinção controller ≠ nó IOS-XE | Inventário/licença/topologia inventados |
| Runbook sessão RO SC-CML-R | Forçar F2 VLAN em IOL (`iosxe-ro-lab`) |
| Paralelismo de **código** com 0047 | I/O autenticado paralelo CML+Forti na mesma sessão |

**F2 (pós-F1, escopo estreito):** VLAN L2 só em candidato capable (`iosxe-l2-cand-lab`) — **não** reabre F2 em IOL.

---

## 4. Estado operacional (2026-09-25 — factual)

| Item | Estado |
|------|--------|
| Alias RO controller / nó | **Presentes** e usados nas sessões F1 PASS (valores **não** neste brief) |
| SC-CML-R / SC-CML-IOSXE-R | **PASS** — evidências datadas em `docs/ops/evidence/` |
| F2 VLAN `iosxe-l2-cand-lab` | **PASS** (2026-09-24) — `f2-cml-iosxe-l2-release-20260924.md` |
| `iosxe-ro-lab` F2 | **`F2_UNSUPPORTED_ON_IOL`** — permanente até nó switching capable |
| Evidência stub `PENDING_AUTH` | **Histórico** — não reabrir como estado corrente |
| B-037-E3 | **PENDING_OFFLINE** (não bloqueia este brief) |

---

## 5. Referências

- [`spec.md`](./spec.md) · [`plan.md`](./plan.md) · [`tasks.md`](./tasks.md)  
- [`../f1-lab-readiness-common/`](../f1-lab-readiness-common/) — gates, estados, evidência  
- Design nó IOS-XE (F1, sem F2): `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`  
- `docs/runbooks/sc-cml-r-leitura.md` · `docs/runbooks/f1-readiness-checklist-cml-forti.md`  
- `docs/runbooks/instalacao-cml-free-planejamento.md` · ADRs 0016 / 0019 / 0020 / 0021 / 0034 / 0036  
- Reconciliação: `docs/reports/2026-09-25-sdd-reconciliation-campanha.md`  
- Parceiro paralelo: [`0047-lab-fortios-leitura`](../0047-lab-fortios-leitura/)
