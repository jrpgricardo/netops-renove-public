# Agente E — revisão independente rede gestão IOS-XE CML (2026-09-22)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| papel | Agente E (revisão pós-apply Cenário 1) |
| veredito_integrador_a | **SAFE_TO_IMPLEMENT** (ciclo live) |
| cenario_ciclo | **1** — Day-0 + SC-CML-IOSXE-R + cleanup |
| escrita_infra | revisão documental + verificação status (sem reabrir allowlist) |
| push | **não** |

> Sanitizado: sem JWT, senha, PEM, fingerprint completo, `.env`, dump de config.

## Escopo

Revisão do pacote apply + evidências live (Day-0, b038 PASS, ciclo, allowlist remove).

Validação mecânica pós-cleanup:

```text
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh selftest → OK (iptables_touched=false)
bash deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh status → DOCKER-USER/INPUT tags: 0
DEVICE_INSTALLATION_ALLOWLIST → vazia (web recreate)
```

## Checklist de riscos

| Critério | Resultado |
|----------|-----------|
| LAN `10.0.2.0/24` como mgmt do nó | **Não** — gestão em `172.20.85.0/24` dedicada |
| System Bridge / NAT como SoT mgmt | **Não** — EC em bridge dedicada |
| Allowlist ampla residual | **Não** — tags 0 · env vazia |
| F2 disfarçado na sessão RO | **Não** — validate/discovery RO; Day-0 lab gated separado |
| Segredos no git | **Não** — FP/senhas só fora do repo (`lab-ro/`) |
| Cleanup | **Confirmado** |
| Controller ≠ nó | **Consistente** |

## Achados

| Severidade | Quantidade | Notas |
|------------|------------|-------|
| bloqueador | **0** | — |
| alto | **0** | — |
| médio | **1** | M-live1: discovery sem hostname/model/uptime (`null`) com `partial=false` — aceitável sob limitação coletor lab; documentar em limitações CML |
| baixo | **1** | B-live1: pin SSH exigiu observe offline (worker iosxe não preenche pending sem pin) — alinhado anti-TOFU; procedimento lab registado na evidência b038 |

## Veredito

```text
CENÁRIO_1_PASS — APPLY_E_SESSÃO_RO_APROVADOS · CLEANUP_OK · F2_NÃO_INICIADA
```

## F2

**Não iniciada.**
