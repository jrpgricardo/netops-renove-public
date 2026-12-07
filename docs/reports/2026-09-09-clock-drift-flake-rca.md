# RCA candidata — flake clock-drift (curl 35 Broken pipe)

Data: 2026-09-09 · Escopo: leitura / diagnóstico · Sem alteração de código · Sem prune

## 1. Como o harness sobe o worker

Fonte: `apps/web/tests/integration/clock-drift.spec.ts` (T135). **Não** usa `startWorkerHarness()`; monta o próprio contêiner.

Fluxo `beforeAll` (timeout 600s):

1. PKI efêmera em `mkdtemp` (`openssl` CA + certs `worker`/`cliente` CN=`web`).
2. `GenericContainer.fromDockerfile(<repo>, deploy/compose/worker.Dockerfile).withTarget("run").build()`.
3. `.withExposedPorts(8443)`, user `10001:10001`, copy PKI + claim pub key, env `WORKER_TLS_*` / `WORKER_CLAIM_*`.
4. Wait: `Wait.forLogMessage(/Uvicorn running|Application startup complete/i)` — **só log**, não HTTP/TLS.
5. Base URL: `https://${getHost()}:${getMappedPort(8443)}/healthz`.
6. Cliente: `curl -sS --max-time 10 --cacert … --insecure --cert/--key` (+ opcional `x-request-time`).

Harness compartilhado análogo: `apps/web/tests/support/worker.ts` (mesmo Dockerfile, mesma Wait por log).

## 2. Padrão documentado RYUK / SERIAL

| Variável | Onde | Por quê |
|----------|------|---------|
| `TESTCONTAINERS_RYUK_DISABLED=true` | `apps/web/tests/support/README.md`; `docs/validation/run-gates-vm.sh` / `run-readiness-vm.sh`; `deploy/compose/tests/run-*-validation-gates.sh`; `playwright.config.ts` | Túnel Docker / suíte longa: Ryuk falha; contêineres param em `afterAll`; órfãos se processo morrer |
| `NETOPS_VITEST_SERIAL=1` | `vitest.config.ts` (fileParallelism off); runners VM + copiloto quickstart | Evita conflito threads + pressão Docker |

Relatório incidente: `docs/reports/2026-09-09-pos-restart-gates.md` — coverage:gate falhou só neste case; int OK antes.

## 3. Causas típicas de `curl: (35) Send failure: Broken pipe` em mTLS healthz

Significado: peer fechou o TCP **durante** handshake/write TLS (não é HTTP 4xx/5xx).

RCA candidatas (ordem de probabilidade sob coverage:gate longo + Ryuk off):

1. **Race readiness**: Wait por log Uvicorn ≠ listener mTLS pronto; primeiro `consultar()` no it SINCRONIZADO colide com accept incompleto → RST/Broken pipe.
2. **Pressão Docker / órfãos**: centenas de harness + Ryuk disabled → port map flaky, daemon lento, contêiner half-dead.
3. **Worker crash pós-start**: falha ao carregar chave/PKI (perm), OOM, restart silencioso — porta mapeada mas processo morto.
4. **Host/port errado**: `getHost()`/`TESTCONTAINERS_HOST_OVERRIDE` vs mapeamento (menos comum em VM nativa).
5. **PKI/cliente**: menos típico para *Broken pipe* (costuma ser alert TLS distinto); `--insecure` já afrouxa verify de nome.

Não é regressão funcional T863/T864 se int passou e só o 1º healthz do clock-drift falhou sob coverage.

## 4. Checklist — 3 reruns isoladas

Em cada rerun (só `clock-drift.spec.ts`, SERIAL+RYUK_DISABLED iguais ao gate):

- [ ] `date -Is`; `docker info` (Containers/Running); `df -h` (sem prune).
- [ ] Contagem órfãos: `docker ps -a --filter name=testcontainers` (ou label) antes/depois.
- [ ] Env efetivo: `NETOPS_VITEST_SERIAL`, `TESTCONTAINERS_RYUK_DISABLED`, `DOCKER_HOST`.
- [ ] Log completo do contêiner worker do teste (id via testcontainers) até/após fail: Uvicorn, traceback, restart.
- [ ] `docker inspect` do container: State.Status/ExitCode/OOMKilled/StartedAt.
- [ ] Timing: ms entre “Uvicorn running” no log e 1º curl; retry manual imediato `curl -v` com mesma PKI tmp (se dir ainda existir) ou 2º curl no mesmo processo.
- [ ] `curl -v` saída: estágio do handshake (ClientHello vs Certificate vs AppData).
- [ ] Host/porta usados na URL vs `MappedPorts["8443/tcp"]`.
- [ ] Resultado binário pass/fail + duração; correlacionar com load (`docker stats` snapshot).
- [ ] Comparar: 3× isolado vs 1× no meio de `coverage:gate` (se flake só no gate longo → pressão/race, não cert).

Critério: ≥2/3 pass isolado + fail só sob suíte longa ⇒ flake operacional (race/pressão), não bug de deriva.
