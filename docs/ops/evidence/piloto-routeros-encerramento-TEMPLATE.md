# Template — evidência de encerramento piloto RouterOS (B-037)

**Copiar** para `piloto-routeros-encerramento-YYYYMMDD.md` **somente** após auth PM de
encerramento (distinta de D-C-01 / SC-134).  
**Plano**: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md`  
**Ordem**: `docs/reports/2026-09-18-planejamento-b037-b038-sc134-bloqueada.md`  
**Hoje**: B-037 **NÃO EXECUTAR** — SC-134 escrita ainda bloqueada (D-C-01/07 **B**).

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| auth_encerramento_pm | quem / quando (texto datado ≠ D-C-01) |
| motivo | `sc134_pass` \| `aborto_sem_escrita` \| `pausa` \| `outro` |
| sc134_ref | evidência SC-134 ou N/A |
| sc134r_ref | evidência SC-134-R |
| vm | `lab-a` |
| resultado | `pass` \| `partial` \| `aborted` \| `PENDING` |

## Fases (E0–E5)

| Fase | Feito? | Nota sanitizada |
|------|--------|-----------------|
| E0 Gate PM | | |
| E1 Trap allowlist | `N/A` se nunca houve apply | |
| E2 Revoke OpenBao RO (+ WRITE se existiu) | só aliases, sem valores | |
| E3 Remoção offline usuários REST | D-B-10 | |
| E4 Pacote evidências + gitleaks | | |
| E5 Decisão promover vs arquivar | | |

## Proibido neste arquivo

Senhas, tokens, usuário REST, header Basic, `.env`, dumps OpenBao/PG, certificados/PEM,
fingerprint TLS completo, IP/FQDN de bancada, dumps de config, conteúdo de backup offline,
claims JWT, saída bruta de UI com segredo.

## Assinatura

- **PM:** ________________ · **Data UTC:** ________
