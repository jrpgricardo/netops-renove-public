# T1422 · republicar catálogo PG Forti address (sim+HW) — 2026-09-25

**Gate:** T1422 · SC-FTG-W catálogo  
**Subagente:** Agente A  
**Alvos:** `lab-a` `.82` (PG owner `netops_boot`) · `netops-e2e-lab` `.81` (AWX container read-only)  
**Mutação appliance `.86`:** não · **kv get:** não · **launch AWX:** não · **push:** não  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T12:43Z |
| tip_hashes_ok | `3310917` (`hash_playbooks.sh --check` + AWX `.81`) |
| veredito_T1422 | **T1422_PASS** |

## Pré-condições

| Check | Resultado |
|-------|-----------|
| `./hash_playbooks.sh --check` (disco `.82`) | **PASS** (14/14) |
| container `compose-awx-lab-api-1` `/app/playbooks/*address*` | = tip (4 SHA) |
| Migração seed | **não** — `0054` só estende `command_class`; SQL lab one-shot |

## Tip / CONTENT_HASHES (hash16)

| Artefato | hash16 |
|----------|--------|
| HW ida `lab_fortios_address_object_hw.yml` | `759900951f606818` |
| HW rb `rollback_fortios_address_object_hw.yml` | `82ed9d797c5a1006` |
| sim ida `lab_fortios_address_object.yml` | `b82039c01a9919b4` |
| sim rb `rollback_fortios_address_object.yml` | `861cb4623f0e4e60` |

## Método (lab)

1. `SELECT` pré: HW ida v1 active `80c43bfa3b19b8b3` (**DIVERGE**); HW rb tip OK; sim **ausentes**.
2. SQL `netops_boot` (org/env herdados das linhas existentes):
   - `UPDATE active=false` na v1 HW ida `80c43bfa…` — **sem** `UPDATE` in-place do `content_hash`.
   - `INSERT` HW ida **version=2** (`rascunho` + hash tip); `awx_job_template_id` / `rollback_playbook_id` herdados.
   - `INSERT` sim rollback + sim ida (version=1) com hashes tip.
3. `homologarPlaybook` (tsx actor `admin_plataforma` lab, correlation `t1422-catalog-republish-20260925`) → `homologado` + trilha `automation.catalog.published` (3 eventos).

## Catálogo PG lab `.82` (pós)

| slug | version | active | homologation | hash16 | tip? |
|------|---------|--------|--------------|--------|------|
| `lab-fortios-address-object-hw` | 1 | f | homologado | `80c43bfa3b19b8b3` | legado inativo |
| `lab-fortios-address-object-hw` | 2 | t | homologado | `759900951f606818` | **sim** |
| `lab-fortios-address-object-hw-rollback` | 1 | t | homologado | `82ed9d797c5a1006` | **sim** (já alinhado) |
| `lab-fortios-address-object` | 1 | t | homologado | `b82039c01a9919b4` | **sim** (novo) |
| `lab-fortios-address-object-rollback` | 1 | t | homologado | `861cb4623f0e4e60` | **sim** (novo) |

## Confirmações

- [x] Sem UPDATE in-place do hash publicado `80c43bfa…`
- [x] Sem sessão SC-FTG-W · sem allowlist · sem launch · sem I/O `.86`
- [x] Sem kv get / valor de segredo · sem senha versionada
- [x] Sem migration de seed · sem push

**Veredito:** `T1422_PASS` — PG lab alinhado ao tip (disco + CONTENT_HASHES + container `.81`).
