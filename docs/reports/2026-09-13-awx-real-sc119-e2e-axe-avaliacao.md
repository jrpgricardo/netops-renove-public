# Avaliação E2E/axe lab AWX — SC-119 / T1066 / T1074

Data: 2026-09-13  
VM: `ubuntu@10.0.64.10`  
Escopo: laboratório Compose (simuladores). Sem hardware. Sem T1028. Lab não derrubado.

## Veredito

**SC-119 não fechado.** Não há Playwright E2E VLAN/`firewall_policy` ida+rollback+axe. Smoke HTTP + launches API no lab: jobs **paralelos/sem token** falharam; depois, jobs **sequenciais com `credential_injection`** ficaram verdes (VLAN 11/13, Forti tipado 14/15) — isso **não** substitui SC-119.

## O que rodou (exit codes)

| Checagem | Resultado | Exit / HTTP |
|---|---|---|
| Containers lab UP (`awx-lab-api`, `sim-iosxe-vlan`, `sim-fortios-policy`) | OK | — |
| `GET :18470/health` e `:18480/health` | OK | HTTP 200 |
| `GET :18500/api/v2/*` sem auth | esperado | HTTP 401 |
| `GET :18500/api/v2/ping/` com Bearer lab | OK | HTTP 200 · `FINAL_SMOKE_EC=0` (ping+templates) |
| `GET` templates `lab-iosxe-vlan`, `…-rollback`, `lab-fortios-fw-policy`, `…-rollback` | OK | HTTP 200 |
| `POST …/launch/` ida+rollback VLAN e FortiOS | aceito | HTTP 201 (`status=pending`) · smoke launch `FINAL_SMOKE_EC=0` |
| Conclusão dos jobs (ensaio E2E inicial) | **FALHA** parcial | paralelos/sem token: `rc=2` / timeout |
| Conclusão dos jobs (smoke sequencial posterior) | **OK** (infra) | VLAN **11**/**13** e Forti tipado **14**/**15** `successful` com `credential_injection` — **não** fecha SC-119 |
| Playwright E2E VLAN/FortiOS (SC-119) | **NÃO EXISTE** | não executado |
| `apps/web/tests/e2e/automacao.spec.ts` + axe | Corte A (plano/aprovação), **não** SC-119 | **não executado** — web app não escutava em `:3000`/`:3001` na VM |
| Axe páginas lab/saúde/alinhamento W1/W2 | lacuna UX (T1062 ainda aberto) | não executado |

Lab permaneceu UP após o ensaio (`LAB_STILL_UP_EC=0`).

## Lacunas para fechar SC-119

1. **Spec Playwright** dedicada: jornada produto (ou equivalente lab) VLAN + FortiOS **ida + pós-check + rollback** com `AxeBuilder` nas telas visitadas (T1066/T1074).
2. **W3** — launch governado ponta a ponta (plano aprovado → AWX lab → callback), não só `tower_api` direto.
3. Jobs Ansible verdes **via produto** (W3) — smoke lab sequencial já verde; SC-119 ainda exige jornada Playwright + axe.
4. Stack web na VM (ou alvo E2E documentado) para axe das páginas de automação.
5. Evidência sanitizada (T1061) e critério numérico D-6-11 / T1067 (10 idas + 4 rollbacks) — fora deste ensaio.
6. T1028 / hardware: **fora**; D-6-09 = A.

## Não feito (de propósito)

- Commit / prune / firewall / `compose down`
- Reuso de token em poll autenticado adicional (bloqueado por política de credencial após o smoke)
- Declaração de SC-119 verde

## Knowledge base (labels para busca)

`find-sc119-tasks` · `find-e2e-automacao` · `vm-lab-ports-smoke` · `vm-deeper-smoke` · `clean-lab-launch-smoke` · `all-job-log-lines` · `e2e-axe-patterns` · `sc119-and-tasks`
