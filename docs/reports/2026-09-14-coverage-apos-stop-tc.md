# Resultado — stop TC autorizados + coverage:gate (2026-09-14)

**Sem commit / merge / push.**

## 1. Precheck (antes do stop)

| Item | Resultado |
|------|-----------|
| `coverage:gate` / integração / Playwright / awx-w3 | **nenhum** processo |
| Containers `netops-awx-w3-validation` | **0** |
| Lab AWX Compose | 3 up (preservados) |

## 2. Stop autorizado

```text
docker stop festive_matsumoto exciting_keller peaceful_saha mystifying_meninsky romantic_sanderson
```

Todos **Exited (0)**. Lab AWX **permaneceu Up**. Sem `rm` / prune / `down` / restart Docker.

## 3. Carga pós-stop

| Momento | load1 | load5 |
|---------|-------|-------|
| Antes stop | ~7,0 | ~9,0 |
| ~4 min depois | 0,27–0,33 | 3,74–3,79 |
| Limiar (≤3,0 / ≤4,0) | **OK** | **OK** |

## 4. coverage:gate

| Item | Valor |
|------|--------|
| Início | 2026-09-14T15:50:13Z |
| Env | `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true` |
| Log | `/tmp/awx-w3-coverage-gate-20260914-155013.out` |
| Desfecho | **FAIL** — `Command failed with signal "SIGTERM"` (~18:12Z, ~2 h 22 min) |
| OOM no kernel | não evidenciado na amostra `dmesg`/journal |
| Cobertura completa | **não** — suíte interrompida no meio (centenas de testes já ✓ no log) |

## 5. Estado atual (após SIGTERM)

| Container | Classe | Status |
|-----------|--------|--------|
| `gracious_davinci` | Testcontainers postgres | Up ~32 min |
| `intelligent_gauss` | Testcontainers postgres | Up ~1 min |
| `compose-awx-lab-*` (3) | Lab AWX | Up (intactos) |
| load1 / load5 | | **~4,6 / 6,2** — **acima** do limiar de novo |

Os dois Postgres TC são **órfãos da suíte interrompida** (não estavam na lista autorizada de stop).

## 6. Próximo passo (precisa autorização)

Para retomar coverage no limiar:

```bash
docker stop gracious_davinci intelligent_gauss
# aguardar load1≤3,0 e load5≤4,0
# relançar coverage:gate com o mesmo env
```

Sem `rm`/prune/`-v`. Não tocar lab AWX.
