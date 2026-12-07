# Monitor de carga VM — coverage W3 (noite 2026-09-14)

**Limiar (pedido PM):** `load1 ≤ 0,75 × vCPU` e `load5 ≤ vCPU`  
**Host:** VM validação · `nproc=4` → limiar load1≤**3,00** · load5≤**4,00**  
**Política:** não parar containers de outros stacks; sem prune/`down -v`.

## Snapshot inicial (UTC 2026-09-14T04:23Z)

| Métrica | Valor |
|---------|--------|
| load1 / load5 | 6,09 / 6,26 → **ALTA** |
| Memória | ~1,1 Gi used / 3,3 Gi |
| Disco `/` | 83 % (69 G / 87 G) |
| Containers ativos | 8 (incl. `compose-awx-lab-*`, sims, Testcontainers de outros ensaios) |
| Commit testado | branch `feature/awx-real-execucao-governada` — **sem commit W3** (histórico local ainda sem HEAD tipificado no worktree Mac) |

## Monitor

- Log VM: `/tmp/netops-awx-w3-load-monitor-20260914-042603.log` (amostra 60 s, prazo 2 h)
- Watcher coverage: dispara `pnpm --filter web coverage:gate` com `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true` **somente** após linha `READY` no log
- Se `TIMEOUT_2H`: bloqueio sanitizado em `/tmp/awx-w3-coverage-night.out` + este diretório atualizado

## Resultado

**TIMEOUT_2H** em `2026-09-14T06:26:12Z` — carga **nunca** entrou no limiar.  
Detalhe: `awx-w3-coverage-bloqueio-20260914.md` nesta pasta.  
`coverage:gate` **não** foi iniciado (correto).
