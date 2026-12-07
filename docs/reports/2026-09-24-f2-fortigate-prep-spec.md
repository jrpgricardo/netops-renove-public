# FR — F2 escrita FortiGate lab (prep governança)

**Data:** 2026-09-24 · **Backlog:** B-038 · **Ciclo:** abertura/prep F2 Forti  
**Incremento F1:** `specs/0047-lab-fortios-leitura` (leitura — **não** expandir escopo F1)  
**Gate F2 proposto:** **`SC-FTG-W`** (distinto de **`SC-FTG-R`**)  
**Estado:** prep documental + interfaces fail-closed · **SC-FTG-W não PASS** · **sem I/O mutador**

> Spec 0047 permanece **F1-only**. Este relatório registra requisitos de F2 para
> rastreabilidade até incremento formal (ex. `0048-*`) e veredito de preparação.

---

## Contexto factual (pós F1)

| Item | Estado |
|------|--------|
| SC-FTG-R | **PASS** — `docs/ops/evidence/b038-f1-forti-20260921.md` |
| Device | `fortigate-lab-ro` · `fortinet`/`fortios` |
| Host identity | TLS confirmada (anti-TOFU) |
| Alias RO | `fortigate-lab-ro` ativo (`api_token`) |
| Discovery | **parcial** (hostname/modelo; sem inventar campos) |
| Allowlist F1 | aplicada e **removida** pós-sessão |
| F2 I/O | **Não iniciado** |
| Alias WRITE | `fortigate-lab-write` — **ABSENT** (metadata) |
| Operação concreta HW | **Unknown** — sem policyid/VDOM/interface/rota inventados |

---

## FR-F2-FTG-01 — Gate e identidade

- ID de gate **`SC-FTG-W`** — nunca reutilizar `SC-FTG-R`, `SC-CML-IOSXE-W`, `SC-134` ou `SC-119`.
- Alvo evidência: appliance FortiOS lab (`netops-fortigate-lab`).
- Pré-requisito duro: evidência RO PASS + HI TLS confirmada + device validado.

## FR-F2-FTG-02 — Par produto e classificação lab

| Campo | Valor |
|-------|--------|
| Par produto (proposta documental) | `(fortios, firewall_policy)` — **não** autoriza I/O sem definição tipada |
| `lab_class` simulador (existente) | `simulador_fortios_policy` / inventário `lab_fortios_policy` — **≠** HW |
| `lab_class` HW (proposta) | **`lab_fortigate_fw_policy`** — **novo**; ≠ simulador |
| `sod_policy` | **`strict`** — proibido `lab_rbac` |

## FR-F2-FTG-03 — Operação tipada (PENDENTE)

| Campo | Estado |
|-------|--------|
| Operação F2 concreta | **`PENDING_OPERATION_DEFINITION`** |
| VDOM / policyid / interfaces / objetos | **Unknown** — **não inventar** |
| Playbook HW appliance | **ausente** (sims HTTP não contam) |
| Rollback catalogado HW | **ausente** |

Enquanto a operação tipada não existir: **proibido** launch AWX mutador, binding WRITE em device e allowlist live.

## FR-F2-FTG-04 — Credenciais

| Alias | Papel | Estado |
|-------|--------|--------|
| `fortigate-lab-ro` | RO — retida; não no launch WRITE | **ativa** |
| `fortigate-lab-write` | WRITE distinta (`api_token` WRITE) | **ABSENT** — criar só via UI/humano |

## FR-F2-FTG-05 — Sessão server-side (modelo)

- Tabela/rota **novas** (ex. `automation_f2_fortios_write_session`) — **≠** SC-134 · **≠** F2 CML.
- Fail-closed sem sessão, fora de janela, sem WRITE, sem HI, sem operação tipada.
- Este ciclo: **modelo documentado**; **nenhuma sessão operacional criada**.

## FR-F2-FTG-06 — Meta operacional (quando operação existir)

- 3 idas verdes + 1 rollback catalogado.
- Auth sessão escrita datada, distinta da leitura F1.
- Serialização: sem SC-134 RouterOS · sem F2 CML paralelo · sem SC-FTG-R autenticado paralelo na mesma janela mutadora.

## FR-F2-FTG-07 — VMs e fronteira

| Papel | VM |
|-------|-----|
| Pré/pós-check / OpenBao / UI | `lab-a` (`.82`) |
| AWX Lab (futuro launch HTTPS) | `netops-e2e-lab` (`.81`) |
| Appliance | `netops-fortigate-lab` (`.86`) — **sem** SSH ubuntu@ · **sem** cofre na appliance (D-F-04) |

## FR-F2-FTG-08 — Artefatos desta entrega

| Artefato | Path |
|----------|------|
| Checklist prep | `docs/runbooks/sc-ftg-w-f2-prep-checklist.md` |
| Template evidência | `docs/ops/evidence/f2-fortigate-TEMPLATE.md` |
| Evidência prep | `docs/ops/evidence/f2-fortigate-preparacao-20260924.md` |
| Módulo fail-closed | `apps/web/lib/automacao/f2-fortios-prep.ts` |
| UX F2 Forti | `apps/web/lib/devices/f2-fortios-readiness.ts` |

---

## Veredito de preparação

**`PENDING_OPERATION_DEFINITION`** (primário) · co-pendente: **`PENDING_WRITE_CREDENTIAL`**.

Não é `READY_FOR_F2_PRECHECK` mutador: precheck RO de estado futuro exige operação tipada.  
Não é `BLOCKED` de infraestrutura: F1 RO + HI estão verdes.
