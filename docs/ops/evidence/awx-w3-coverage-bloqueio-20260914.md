# Bloqueio sanitizado — coverage:gate W3 (2026-09-14)

**Veredito:** `coverage:gate` **NÃO executado**  
**Motivo:** carga da VM acima do limiar por ≥ 2 h; política noturna impede afrouxar ou parar outros stacks.

## Limiar (pedido PM)

| Métrica | Limiar (nproc=4) | Observado (faixa 2 h) |
|---------|------------------|------------------------|
| load1 | ≤ 0,75 × 4 = **3,00** | ~5,1–9,1 (sempre ALTA) |
| load5 | ≤ 4,00 | ~6,3–8,3 (sempre ALTA) |

## Snapshot no bloqueio (UTC 2026-09-14T06:26Z)

| Item | Valor |
|------|--------|
| uptime load | ~7,9 / 8,1 / 7,9 |
| Memória | ~1,1 Gi / 3,3 Gi |
| Disco `/` | 83 % (69 G / 87 G) |
| Containers ativos (nomes) | `compose-awx-lab-api-1`, `compose-sim-iosxe-vlan-1`, `compose-sim-fortios-policy-1`, + 5 Testcontainers/outros |
| Ação sobre outros stacks | **nenhuma** (não parados) |
| Commit / HEAD W3 | sem commit W3 (pedido PM; branch local sem tip de merge) |

## Artefatos na VM (fora do Git)

- `/tmp/netops-awx-w3-load-monitor-20260914-042603.log` — `TIMEOUT_2H utc=2026-09-14T06:26:12Z`
- `/tmp/awx-w3-coverage-night.out` — `BLOCKED_HIGH_LOAD`

## O que continua verde (não reexecutado nesta janela)

Callback live, SC-119, D-6-11, worker gates — ver `awx-w3-lab-20260914.md` e relatórios 2026-09-13/14.

## Próximo passo

Reexecutar **uma vez** na VM, serializado:

```bash
export NETOPS_VITEST_SERIAL=1 TESTCONTAINERS_RYUK_DISABLED=true
# somente com load1≤3 e load5≤4
pnpm --filter web coverage:gate
```

Após sync oficial (`deploy/scripts/sync-to-validation-vm.sh`). Sem `test:integration` separado se coverage passar.
