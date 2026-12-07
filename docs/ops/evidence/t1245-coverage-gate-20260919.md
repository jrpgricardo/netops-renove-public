# T1245 — coverage:gate completo (`netops-integration` / `.80`) — 2026-09-19

**Resultado:** `pass`  
**Comando:** `NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true pnpm --filter web coverage:gate`  
**Serialização:** após E2E/AWX na `.81` / Playwright na `.82`

| Métrica | Valor |
|---------|--------|
| Test Files | 206 passed · 2 skipped |
| `lib/automacao` lines | **90%** (piso 90%) |
| EXIT | `0` |

**Nota:** 1ª tentativa falhou por clone `.80` desatualizado + piso automacao 88.27%; sync + testes unitários T1285/inventory-eval fecharam o gap. Worker gates **não** rodados (sem mudança Python).
