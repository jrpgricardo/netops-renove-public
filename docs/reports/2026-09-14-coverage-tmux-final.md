# coverage:gate completo via tmux — 2026-09-14

**Sem commit.** Sessão `tmux netops-coverage` · log `/tmp/netops-coverage-final.out`

## Execução

| Item | Valor |
|------|--------|
| Pré-carga | load1=0,22 · load5=0,16 (≤3,0 / ≤4,0) |
| Início UTC | 2026-09-14T20:41:26Z |
| Fim UTC | 2026-09-14T22:45:03Z |
| Duração parede | **~2 h 4 min** (7394 s no Vitest) |
| Env | `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true` |
| PID pnpm (registro) | 3268181 / 3268174 |
| **EXIT_CODE** | **0** |

## Testes

| | |
|--|--|
| Test Files | **188 passed** (188) |
| Tests | **1886 passed** · 5 skipped (1891) |
| Failures | **0** |

## Cobertura (v8)

| Escopo | % Stmts | % Branch | % Funcs | % Lines |
|--------|---------|----------|---------|---------|
| **All files** | **79,8** | 81,64 | 89,98 | **79,8** |
| lib/automacao | 92,34 | 84,6 | 98,71 | 92,34 |
| lib/scope | 100 | 100 | 100 | 100 |
| lib/rbac | 96,87 | 88,88 | 80 | 96,87 |
| lib/audit | 99,11 | 89,71 | 100 | 99,11 |
| lib/vault | 100 | 85,1 | 100 | 100 |
| lib/identity | 94,26 | 85,95 | 97,56 | 94,26 |
| lib/retention | 97,22 | 87,5 | 100 | 97,22 |
| lib/alerting | 96,56 | 89,85 | 94,11 | 96,56 |
| lib/scheduler | 92,18 | 86,88 | 86,95 | 92,18 |
| lib/connectors | 92,6 | 81,39 | 96,29 | 92,6 |
| lib/devices | 90,74 | 75,68 | 96,61 | 90,74 |
| lib/db | 90,69 | 92,3 | 77,77 | 90,69 |

Piso global 70 % e módulos críticos ≥90 % stmts: **gate verde**.

## Órfão Testcontainers (não parado)

| Nome | Imagem | Desde | Labels |
|------|--------|-------|--------|
| **musing_lewin** | postgres:16-alpine | 22:03:38Z (~45 min ao fim do gate) | `org.testcontainers=true` session `1f23bc859708` |

**Aguardando autorização** para `docker stop musing_lewin` (sem rm/`-v`).

Lab AWX Compose **não** tocado.
