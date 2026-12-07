# E2E/axe — pós B/C/D SC-FTG-W (2026-09-25)

**VM:** `netops-e2e-lab` (`.81`) · worktree `/opt/netops/worktrees/f1-e2e`  
**Tip:** `cffde55` (bundle `.82` → `.81`; pós coverage `.80`)  
**Pré-condição:** `pnpm --filter web build` → `.next/BUILD_ID=VAJsIUo8i4PRpMoU22Tah`  
**Comando:** `NETOPS_E2E_LOGIN_RATE_LIMIT=500 TESTCONTAINERS_RYUK_DISABLED=true pnpm exec playwright test --reporter=list`  
**Log:** `/tmp/netops-e2e-bcd-20260925.log` (host `.81`)

## Resultado

| Campo | Valor |
|-------|--------|
| Veredito | **PASS** |
| Tests | **31 passed** · **11 skipped** |
| Duração | ~2.4 min |
| Sync | git bundle `.82` → `.81` (sem push) |

F1 readiness CML/Forti/IOS-XE + axe verdes. Skips = specs AWX lab SC-119/SC-133 (flag/ambiente).

**Coverage `.80`:** PASS · `campanha-coverage-gate-bcd-20260925.md` (81.57%)

## Confirmações

- [x] Serializado após coverage (sem paralelo `.80`/`.81`)
- [x] Sem I/O Forti live / mutação appliance
- [x] Sem push / segredo em Git
