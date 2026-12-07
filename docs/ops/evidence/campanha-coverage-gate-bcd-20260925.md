# Coverage gate — pós B/C/D SC-FTG-W (2026-09-25)

**VM:** `netops-integration` (`.80`) · worktree `/opt/netops/worktrees/f1-coverage`  
**Tip:** `f3da8bb` (bundle `.82` → `.80`; commits docs/`6d129e3`+ posteriores ≠ runtime coverage)  
**Comando:** `NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web coverage:gate`  
**Log:** `/tmp/netops-coverage-bcd-20260925.log` (host `.80`)

## Resultado

| Campo | Valor |
|-------|--------|
| Veredito | **PASS** |
| Test Files | **240 passed** · 2 skipped (242) |
| Stmts global | **81.57%** (≥ 70%) |
| `lib/automacao` | **91.8%** |
| `lib/connectors` | **92.6%** |
| `lib/devices` | **93.23%** |
| `lib/audit` / `vault` / `scope` | ≥ 99% / 99% / 100% |
| Sync | git bundle `.82` → `.80` (sem push) |

## Confirmações

- [x] Sem paralelo com `.81`
- [x] Sem I/O Forti / mutação live
- [x] Sem push

**Próximo NOW-OPS:** E2E/axe em `.81` (UI Agente D material).
