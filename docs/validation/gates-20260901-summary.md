# Evidências de gates — VM Linux 2026-09-01 (prontidão end-to-end)

**Host:** `ubuntu@10.0.2.10`  
**Branch:** `experiment/cursor-incremento-2`  
**Runner:** `docs/validation/run-readiness-vm.sh`  
**Run ID:** `20260901-180617`  
**Duração total:** ~32 min (integration serial + coverage + worker + validar + isolamento + gitleaks)

> Evidência sanitizada — sem IPs reais de cliente, tokens, senhas, `.env`, certificados ou logs brutos.

## Pré-condições

| Etapa | Resultado |
|---|---|
| Sync | `deploy/scripts/sync-to-validation-vm.sh` — OK (PKI `*.crt` preservados no destino) |
| PKI | `issue.sh verify` — OK (app + worker) |
| Compose | `docker compose up -d` — OK (postgres, openbao, redis, web, worker) |
| Vitest VM | `NETOPS_VITEST_SERIAL=1` via `vitest.config.ts` (sem flags CLI conflitantes) |

## Resultado por gate (passagem única end-to-end)

| Gate | Exit | Duração (s) | Status | Notas |
|---|---:|---:|---|---|
| compose up | 0 | 0 | **PASS** | Stack base ativa |
| `test:integration` | 0 | 1120 | **PASS** | 81 files, **778 tests** |
| `coverage:gate` | 0 | 287 | **PASS** | 123 files, 1256 passed; **97.08%** global |
| worker build | 0 | 2 | **PASS** | imagem `netops-worker-test` |
| worker `gates.sh` | 0 | 46 | **PASS** | ruff, mypy, pytest, pisos connectors/devices |
| `validar-dispositivo-2.sh` | 0 | 412 | **PASS** | **22 casos, 0 falha(s)** |
| compose restore | 0 | 0 | **PASS** | PKI validada + `force-recreate web worker` pós-validar |
| `test_isolation.sh` | 0 | 44 | **PASS** | **27 casos, 1 adiado** (ver abaixo) |
| gitleaks | 0 | 2 | **PASS** | `no leaks found` |

## Único adiamento — `test_isolation.sh` caso [14]

| Campo | Valor |
|---|---|
| **Caso** | `[14] destino DENTRO da allowlist é alcançável` (caso **6h** no código) |
| **Motivo** | Simulador de **conector** (`simulador` em `docker-compose.testes.yml`) não está ativo na stack base |
| **Mensagem** | `ADIADO simulado fora do ar (suba a sobreposicao de validacao). NAO conta como falha.` |
| **Pré-existente** | Sim — documentado em `deploy/host-firewall/tests/test_isolation.sh` (cabeçalho L16–19, caso 6h L291–299, rodapé L568–572) |
| **Bloqueia Inc 2?** | **Não** — Incremento 2 valida dispositivos via `validar-dispositivo-2.sh` + `devices-testes.yml` (22/22 verdes). O adiado cobre prova positiva do lado **conector** (Inc 1B), não escopo de dispositivos. |

## Correções aplicadas nesta sessão

1. **Vitest:** `NETOPS_VITEST_SERIAL=1` em `vitest.config.ts` — elimina `RangeError: minThreads/maxThreads conflict`.
2. **PKI/sync:** `sync-to-validation-vm.sh` preserva `*.crt`, `ca.srl`, `simulador.key` (antes só `*.key` era protegido; `rsync --delete` apagava certificados).
3. **Runner:** `run-readiness-vm.sh` restaura Compose e valida PKI entre `validar-dispositivo` e `test_isolation`.

## Higiene repositório

| Ação | Item |
|---|---|
| `.gitignore` | `*.egg-info/`, `docs/tmp/`, `.github/hooks/` |
| Não versionado | `.cursorrules`, `docs/performance-baseline-1a2.json`, logs `/tmp/` na VM |

## Artefatos brutos (não versionados)

`/tmp/netops-readiness-20260901-180617.{log,summary.txt,extract.txt}` na VM.
