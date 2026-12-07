# F2 FortiGate · Address Object — simulação avançada Fase D (2026-09-25)

**SIMULATION ONLY** — evidência de código/simulador. **Nunca** sessão live SC-FTG-W.  
**Sem** I/O mutador appliance `.86` · **sem** allowlist live · **sem** kv get / secret-bridge · **sem** push.

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| escopo | gaps avançados simuláveis (create/present/rollback/absent · timeout DELETE/GET · drift · cleanup residual · cofre/SoD/janela unit) |
| evidência | **sintética / unit** — não substitui pré-voo live nem 3+1 |

## Gaps cobertos nesta fatia

| Cenário | Artefato | Resultado |
|---------|----------|-----------|
| Fluxo canônico create→present→rollback→absent | `test_servidor_fortios_address.py` | pytest |
| Timeout POST / DELETE / GET | modo `timeout` | cliente estoura; sem mutação indevida |
| Drift (applied=True, ownership ausente no store) | modo `drift` | pós-check diverge |
| Cleanup residual pós-drift | pytest + `avaliarCleanupF2Fortios` | residual / interrupt fail-closed |
| Cofre ausente / SoD / janela | `f2-fortios-address-convergence.spec.ts` matrix | códigos live fail-closed |
| Convergência present/absent | `f2-fortios-address-convergence.ts` | puro, sem I/O |

## Bloqueios live EXTERNAL (inalterados)

| Código / pendência | Por quê |
|--------------------|---------|
| `PENDING_RO_CREDENTIAL_RESEED` | reseed operacional humano |
| `PENDING_SOD_EXECUTOR` | 3º ator + §6 formulário |
| Janela / `GO_REAL_SESSION` | decisão humana + checks live |
| Allowlist / WRITE bind / launch `.86` | proibido nesta evidência |
| T1422 republicar `content_hash` | operacional `.81` |

## Confirmações

- [x] **SIMULATION ONLY** — sem sessão F2 real
- [x] Sem I/O `.86`
- [x] Sem segredo / `.env` / PEM / FP completo
- [x] Sem prune / push / merge
- [x] Campanha continua (EXTERNAL ≠ encerramento)
