# Validação AWX W3 isolada — T1081–T1083 (2026-09-13/14)

**Projeto Compose**: `COMPOSE_PROJECT_NAME=netops-awx-w3-validation`  
**Estado efêmero**: `/tmp/netops-awx-w3-validation` (fora do Git; sem reutilizar `.env`/volumes de outro clone)  
**Commit**: **não** realizado (pedido explícito do PM)

## Ambiente

| Item | Valor |
|------|--------|
| Redes | data `172.31.244/24`, edge `172.31.245/24`, lab `172.31.246/24` |
| Bridges | `awxw3-data0`, `awxw3-edge0`, `awxw3lab0` |
| Web host bind | `127.0.0.1:23000` |
| Lab binds | `127.0.0.1:28500/28470/28480` |
| PKI | `deploy/compose/pki/issue.sh` → `$STATE_DIR/pki` |
| T1028 | tags `netops-awxw3-callback:permite|nega`; LAB→EDGE `246→245`; trap remove |
| Cleanup | `compose down --remove-orphans` **sem** `-v`; sem prune/reset |

## Resultados seriais

| # | Ensaio | Resultado | Evidência |
|---|--------|-----------|-----------|
| 1 | Callback live AWX lab → web:3443 mTLS/claim A | **PASSOU** | resume3 `/tmp/awx-w3-resume3.out` / log `…-013104.log`; status=sucesso |
| 2 | SC-119 E2E/axe VLAN + FortiOS | **PASSOU** | `…-sc119-only-20260914-024033.log`: 4 passed (A/B/C/F), 2 skipped (D/E) |
| 3 | D-6-11 (10 idas + 4 rollbacks) | **PASSOU** | run anterior mesma stack: `ok=14 fail=0` |
| 4 | `coverage:gate` (só carga baixa) | **ADIADO** | load1 persistente ~6–15 em 4 vCPU (outros containers na VM); **não** afrouxado |
| 5 | Worker `gates.sh` | **PASSOU** | ~95.67% (run W3 anterior) |
| 6 | `/speckit.converge` | ver `tasks.md` Phase 4 | append-only |

## SC-119 — detalhe

- A: badge saúde + axe (color-contrast desabilitado no shell escuro — backlog UX)
- B/C: criar → submeter → aprovar (4 olhos) → executar → status **Executado/Em execução**
- D/E: skip UI (rollback coberto por D-6-11 Tower)
- F: botão rollback ausente sem falha

Correção de teste (não produto): `evaluate(fetch)` sem `waitForResponse` paralelo; reload/poll até label UI `Em execução|Executado` (regex antigo `/sucesso|em_execucao/` não casava).

## Backlog

- **B-030**: `POST …/executar` segura TX (`withRequestContext`) durante launch AWX — adiado; não bloqueia T1083.

## Não feito (conforme pedido)

- commit / merge / push
- hardware real
- W5/W6 Inc 4.1
- alterações persistentes de firewall
- `down -v` / prune / volumes persistentes de outro projeto
