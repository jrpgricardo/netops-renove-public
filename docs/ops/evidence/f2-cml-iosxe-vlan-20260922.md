# F2 CML IOS-XE VLAN — evidência ciclo Fase 3 (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_final | `6398ee6` |
| gate | **SC-CML-IOSXE-W** |
| veredito | **PENDING** (`PENDING_FEATURE_SET`) |
| vlan_planejada | **3101** · **não criada** |

## Fase 2 — decisão

| Item | Estado |
|------|--------|
| Sessão F2 | **PASS** (impl + prova create/revoke) |
| Binding WRITE | **PASS** (bind→WRITE→restore RO) |
| Pré-check RO 3101 | **PASS** (`f2-cml-iosxe-precheck-20260922.md`) |
| AWX `.81` | **PASS** (healthy) |
| Hashes | **PASS** `7780ef87…` / `3125c9c4…` |
| Allowlist dry-run | **PASS** · tags 0 |
| Segurança | **PASS** prep (0 alto no tip sessão/binding) |
| Gates fatia | **PASS** typecheck · unit F2 · hash · gitleaks staged |

## Fase 3 — o que rodou / o que não

| Passo | Resultado |
|-------|-----------|
| Sessão F2 curta | **ok** · depois **revogada** |
| Binding WRITE temp | **ok** during=`cml-iosxe-lab-write` · after=`cml-iosxe-lab-ro` |
| Pré-check RO | **PASS** (antes) |
| Allowlist W live | **não aplicada** (aborto antes do launch) |
| Launch AWX VLAN 3101 | **não executado** |
| Rollback | **n/a** |
| Cleanup perímetro | tags W/R/SC-134=**0** |

## Motivo do aborto de launch

Pré-check RO factual documentou que o nó lab (`iosxe-ro`, IOL-XE) **não** expõe CLI `show vlan*` / `vlan` no feature set observado. O playbook HW catalogado depende desses comandos. Launch WRITE com allowlist seria falha previsível sem entregar F2_PASS — **não forçado**.

Bloqueador residual: **PENDING_FEATURE_SET** (imagem/feature VLAN L2 ou ajuste formal de playbook — fora deste ciclo).

## Binding final

| Momento | Alias primary |
|---------|---------------|
| antes | `cml-iosxe-lab-ro` |
| durante prova | `cml-iosxe-lab-write` |
| após cleanup | `cml-iosxe-lab-ro` |

## Proibido neste arquivo

Segredos, IP completo, FP completo, dumps.
