# Diagnóstico SIGTERM — coverage:gate (2026-09-14)

**Sem relançar coverage.** Stop autorizado dos órfãos `gracious_davinci` / `intelligent_gauss`: **feito** (Exited 0). Lab AWX intacto.

---

## 1. Origem do SIGTERM

| Hipótese | Evidência | Veredito |
|----------|-----------|----------|
| OOM killer | `dmesg` / journal sem “Out of memory” / “Killed process” | **Descartada** |
| Timeout vitest/pnpm interno | Log termina com `Command failed with signal "SIGTERM"` sem timeout de teste | **Descartada** |
| Timeout Cursor AwaitShell do **poller** | Poll `seq 1 120` × 60s; wall **8522799 ms ≈ 2 h 22 min**; `TIMEOUT_POLL` às **18:12:40Z** | **Gatilho temporal** |
| SSH do poller | `sshd-session[2404282]: session closed` **18:12:40Z** (mesmo segundo do TIMEOUT_POLL) | **Correlacionado** |
| **systemd session scope** | `session-502.scope: Killing process 2404220 (node) … SIGTERM` **18:12:51Z**; em seguida `Stopped session-502` e `Removed slice user-1000.slice` | **Causa direta** |

Trecho journal (UTC):

```text
18:12:40 sshd … session closed (poll SSH)
18:12:51 systemd: session-502.scope: Killing process 2404220 (node) with signal SIGTERM
         (+ vitest, esbuild, vitest worker)
18:12:51 session-502 Consumed … 2h 22min 39s wall … 641.5M peak
18:12:52 Removed slice user-1000.slice
```

`Linger=no` para o usuário `ubuntu`. O `nohup … &` **não** tirou o job do cgroup `session-502.scope` (sessão SSH que lançou o coverage às 15:50:12Z). Quando a fatia de usuário foi derrubada (fecho da sessão longa de poll / último logout efetivo), o systemd mandou **SIGTERM** na árvore inteira.

**Conclusão:** não foi OOM nem falha do gate. Foi **interrupção externa por teardown systemd da sessão SSH**, alinhada ao fim do poller Cursor (~2 h 22 min).

---

## 2. Timeouts efetivos

| Camada | Limite efetivo nesta corrida |
|--------|------------------------------|
| Poller agente (`for i in 1..120; sleep 60`) | **120 min** nominais ≈ **142 min** de parede (SSH lento) |
| Cursor `AwaitShell` sobre o poller | ~**8523 s** (~2 h 22 min) até `exit 2` / TIMEOUT_POLL |
| `pnpm` / `vitest` | **sem** timeout global que explique o kill |
| systemd `session-502` | viveu enquanto o job esteve no scope; kill no stop do scope |

Não há “timeout máximo do coverage” no produto — o teto veio do **monitoramento via SSH no agente**.

---

## 3. Progresso e duração estimada

| Métrica | Valor |
|---------|--------|
| Início log | 15:50:13Z |
| Kill | 18:12:51Z (**2 h 22 min** de parede) |
| Specs com `✓` no log | **158** arquivos únicos |
| Specs totais em `apps/web/tests` | **196** |
| Restantes (aprox.) | **~37** (incl. várias integrações pesadas) |
| Soma dos tempos de suíte no log | ~**112 min** de CPU de teste reportado |
| Ritmo | ~158 arquivos / 142 min ≈ **1,1 arquivo/min** (mix unit+integration) |

**Estimativa para run completo (mesmo hardware, serial + Ryuk off):**

- Restante: ~37/158 × 142 min ≈ **~35–50 min**, com folga se integrações restantes forem lentas → **+45–90 min**
- **Total esperado:** cerca de **3 h – 4 h** de parede (esta corrida já tinha ~80 % dos arquivos)

Não reduzir suíte nem pisos.

---

## 4. Como rodar coverage completo sem interrupção externa

Ordem recomendada (sem afrouxar testes):

1. **Carga:** load1 ≤ 3,0 e load5 ≤ 4,0; lab AWX pode ficar up (CPU ~0).
2. **Lançar fora de sessão SSH mortal**, por exemplo:
   - `systemd-run --user --scope --unit=netops-coverage.scope …` com **user linger** (`loginctl enable-linger ubuntu`), **ou**
   - `tmux`/`screen` dedicado na VM, **ou**
   - script em `/tmp` + `systemd-run -p ...` system scope.
3. **Redirect** só para arquivo: `… > /tmp/coverage-….out 2>&1`.
4. **Não** amarrar o job a um `ssh` longo do Cursor; o agente só faz **poll curto e periódico** do log/PID (`tail`/`pgrep`), cada SSH de segundos.
5. Env: `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true`.
6. Orçamento de observação do agente: **≥ 5 h** ou poll até aparecer resumo Vitest / exit code no log — **não** `seq 120` como teto duro do processo.
7. Ao fim: `docker stop` só órfãos TC novos se necessário (autorização nomeada), sem prune/`-v`.

**Não recomendado:** aumentar timeout do poller SSH mantendo o coverage como filho da mesma sessão — mascara o problema.

---

## 5. Estado pós-stop (agora)

| Item | Status |
|------|--------|
| `gracious_davinci` / `intelligent_gauss` | Exited (0) |
| Lab AWX (3) | Up |
| load1 / load5 | ~**2,1 / 2,6** (abaixo do limiar coverage) |
| coverage | **não** relançado (aguardando sua decisão) |
