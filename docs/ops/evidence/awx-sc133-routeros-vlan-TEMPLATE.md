# Template — evidência sanitizada SC-133 (RouterOS VLAN simulador)

**Data UTC:** YYYY-MM-DD  
**Incremento:** `specs/0045-piloto-lab-routeros-vlan` · T1240 / SC-133  
**Projeto Compose:** `netops-awx-sc133-routeros`  
**Estado efêmero (fora do Git):** `/tmp/netops-awx-sc133-routeros` (`STATE_DIR`)  
**lab_class:** `lab_routeros_vlan` (não criar `simulador_routeros_vlan`)

## VMs

| Papel | Hostname | IP |
|-------|----------|-----|
| **Autorizada** (E2E/Compose/axe) | `netops-e2e-lab` | `10.0.2.81` |
| Desenvolvimento local (docs/código) | `lab-a` | `10.0.2.82` |

**Proibidas neste ensaio:** `netops-integration` (`.80`) em paralelo com `.81`;  
`netops-services` (`.84`), `netops-cml-free` (`.85`), `netops-fortigate-lab` (`.86`);  
qualquer host com **RB5009 / hardware real** (SC-134 / T1241 — fora de SC-133).

## Escopo

- Simulador RouterOS VLAN lab apenas (`sim-routeros-vlan` / inventário lógico).
- Sem RB5009, sem IP de bancada no git, sem token/`.env` versionados.
- Sem `down -v`, prune, reset ou alteração persistente de firewall.

## Checklist de ensaio

| Ensaio | pass/fail/skip/PENDING | Nota sanitizada |
|--------|------------------------|-----------------|
| E-01 ida (pós-check + evidência) | | |
| E-02 rollback catalogado | | |
| axe (shell Automação / jornada) | | |
| Audit no-secret (trilha sem credencial/token) | | |
| gitleaks (`gitleaks dir . --no-banner`) | | |

## Artefatos de orquestração (referência)

| Peça | Caminho |
|------|---------|
| Spec Playwright | `apps/web/tests/e2e/automacao-awx-lab-sc133.spec.ts` |
| Runner E2E | `deploy/compose/tests/awx-sc133-e2e.sh` / `run-awx-sc133-e2e.sh` |
| Env/state | `deploy/compose/tests/awx-sc133-validation-env.sh` → `STATE_DIR` |
| Config Playwright | `apps/web/playwright.awx-sc133.config.ts` |

## Proibido neste arquivo

Segredos, tokens AWX, Bearer, connection strings, claims JWT, dumps OpenBao/PG,
certificados privados / PEM / PKCS#12, `.env`, fingerprint TLS completo, IP real de
bancada, saída bruta Playwright com cookie ou dados de tenant.

## Assinatura / operador

- **Operador de Plataforma:** _pendente_  
- **Notas:** evidência de lab simulador (SC-133); **não** autoriza SC-134 / RB5009 / W5.
