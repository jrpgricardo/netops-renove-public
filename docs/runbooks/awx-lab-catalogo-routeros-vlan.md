# Runbook — catálogo RouterOS bridge-vlan (lab)

**Escopo**: W2-RosVlan (T1224). **Sem** IP de bancada, **sem** API token real,
**sem** RB5009 neste procedimento. Alvo = simulador `sim-routeros-vlan` no
Compose AWX Lab.

## Artefatos

| Item | Caminho / ID |
|------|----------------|
| Ida | `deploy/compose/awx-lab/playbooks/lab_routeros_bridge_vlan.yml` |
| Rollback | `deploy/compose/awx-lab/playbooks/rollback_routeros_bridge_vlan.yml` |
| Hashes | `CONTENT_HASHES.md` + `./hash_playbooks.sh --check` |
| JT Tower | `lab-routeros-vlan` / `lab-routeros-vlan-rollback` |
| Inventário | grupo `[lab_routeros_vlan]` → host lógico `sim-routeros-vlan` |
| Binding | `lab_class=lab_routeros_vlan`, `inventory_name=sim-routeros-vlan` |

## Homologar (admin_plataforma)

1. Calcular hashes: `cd deploy/compose/awx-lab/playbooks && ./hash_playbooks.sh`.
2. Conferir tabela em `CONTENT_HASHES.md` (`./hash_playbooks.sh --check`).
3. Inserir/atualizar linhas `automation_playbook`:
   - slug `lab-routeros-vlan` → `awx_job_template_id=lab-routeros-vlan`,
     `platforms={routeros}`, `command_class=vlan`, `lab_only=true`,
     `content_hash=<sha ida>`, `rollback_declared=true`,
     `rollback_playbook_id` = id da linha de rollback.
   - slug `lab-routeros-vlan-rollback` → JT `lab-routeros-vlan-rollback`,
     hash do YAML de rollback.
4. `POST /api/automacao/catalogo/playbooks/{id}/homologar` com o `content_hash`
   (SHA-256 64 hex). Drift → `awx_drift` (fail-closed).

## Variante HW (T1271) — YAML pronto; homologação/launch BLOQUEADOS

Slugs `lab-routeros-vlan-hw` / `lab-routeros-vlan-hw-rollback`. YAML:
`lab_routeros_bridge_vlan_hw.yml` / `rollback_routeros_bridge_vlan_hw.yml`.
Inventário grupo `[lab_routeros_vlan_hw]` host lógico `lab-routeros-hw` —
**sem** IP. HTTPS `:443` + `extra_vars.target` runtime. Binding futuro:
`inventory_name` ≠ `sim-routeros-vlan` (gate T1265).

**Não homologar nem launch contra RB5009** até formulário SC-134 assinado
(D-C-01/06 Autorizados lab — Autonomia de Laboratório; homologar HW na sessão).

## Extra_vars de ensaio (sem segredo)

```json
{
  "vlan_id": 3001,
  "bridge": "bridge-lab",
  "tagged": ["ether2"],
  "untagged": [],
  "name": "lab-vlan-3001",
  "state": "present"
}
```

`credential_injection` só em memória no launch (ADR-0035) — nunca em git,
inventário, runbook ou trilha.

## Fora deste runbook

Firewall/nftables, allowlist de host, token real, execução/rollback vivo na
RB5009 (W4 + autorização nomeada).
