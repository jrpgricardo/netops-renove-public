# AWX lab · rebuild playbooks Address Object embutidos — 2026-09-25

**Gate:** T1421 · SC-FTG-W  
**Alvo:** `netops-e2e-lab` `.81` · container `compose-awx-lab-api-1`  
**Mutação appliance `.86`:** não  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T08:43Z |
| tip_dev_a | `1184a6c` |
| ação | `docker compose build awx-lab-api` + `up -d --force-recreate --no-deps awx-lab-api` |
| sim Forti | já reconstruído em ciclo DEV_READY |

## Hashes no container (pós-rebuild)

| Arquivo | SHA-256 |
|---------|---------|
| `lab_fortios_address_object.yml` | `b82039c01a9919b4be9e6937a1ec7af083a2ca1b91e70991be7bc6e5ea429c05` |
| `lab_fortios_address_object_hw.yml` | `759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0` |
| rollback sim | `861cb462…` (inalterado) |
| rollback HW | `82ed9d79…` (inalterado) |

Syntax-check ida sim: **OK**.

## Catálogo DB (pendência T1422)

| slug | hash16 no PG lab `.82` | alinhado ao disco? |
|------|------------------------|--------------------|
| `lab-fortios-address-object-hw` | `80c43bfa3b19b8b3` | **não** — ainda tip antigo |
| `lab-fortios-address-object-hw-rollback` | `82ed9d797c5a1006` | sim |

**Desbloqueio T1422:** `admin_plataforma` republica **nova versão** via `POST …/homologar` com hash `75990095…` (nunca sobrescrever linha ativa). Sem segredo neste stub.

## Confirmações

- Sem push · sem `.86` · sem segredo versionado · sem `prune`/`down -v`
