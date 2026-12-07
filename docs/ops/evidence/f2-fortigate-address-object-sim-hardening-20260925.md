# F2 FortiGate · Address Object — hardening de simulação (2026-09-25)

**SIMULATION ONLY** — evidência de código/simulador. **Nunca** sessão live SC-FTG-W.  
**Sem** I/O mutador appliance `.86` · **sem** allowlist live · **sem** kv get / secret-bridge · **sem** push.

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| branch | `feature/f2-forti-simulation-hardening` |
| escopo | gaps residuais **simuláveis** (timeout sim · VDOM N/A · guards sessão/hash/vault · cleanup tags) |
| evidência | **sintética / unit** — não substitui pré-voo live nem 3+1 |

## Entregas desta fatia

| Item | Artefato | Resultado |
|------|----------|-----------|
| Modo simulador `timeout` | `servidor_fortios_policy.py` + pytest | hang/atraso → cliente estoura; store sem persistência |
| Assert VDOM N/A | `assertVdomNaF2Fortios` | aceita N/A/ausente; rejeita `root`/nome |
| Códigos fail-closed | `live-prerequisites` + `session-guards` | `PRECHECK_RO_VAULT_UNAVAILABLE` · `PRECHECK_SESSION_EXPIRED` · `PRECHECK_PLAYBOOK_HASH_DIVERGE` · `f2_fortios_sessao_expirada` |
| Cleanup / tags residuais | `f2-fortios-cleanup-precheck.ts` | `CLEANUP_INCOMPLETE` / `_AFTER_INTERRUPT` se tags/sessão/WRITE ≠ 0 |

## Gates executados (fatia)

| Gate | Resultado |
|------|-----------|
| vitest unit (7 specs F2 tocados) | **PASS** · 67 tests |
| pytest `test_servidor_fortios_address.py` (venv worker) | **PASS** · 11 tests (incl. timeout hang) |

## Bloqueios live ainda externos (inalterados)

| Código / pendência | Por quê |
|--------------------|---------|
| `PENDING_RO_CREDENTIAL_RESEED` / vault RO 404 | reseed operacional humano |
| `PENDING_SOD_EXECUTOR` | 3º ator + §6 formulário |
| Janela / pré-voo `GO_REAL_SESSION` | decisão humana + checks live |
| Allowlist / WRITE bind / launch `.86` | proibido nesta evidência |
| Republicar `content_hash` pós-rebuild AWX | operacional `.81` |

## Confirmações

- [x] **SIMULATION ONLY** — sem sessão F2 real
- [x] Sem I/O `.86`
- [x] Sem segredo / `.env` / PEM / FP completo
- [x] Sem prune / push / merge
