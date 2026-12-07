# H-F2-L2 — FSM F2 Forti: `EXECUTING→PASS` exige cleanup

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| tarefa | **H-F2-L2** (parecer residual baixo) |
| VM | `lab-a` `.82` |
| tip_partida | `800ed53` · tip feature `a47e779` · HEAD docs `324334e` |
| escopo | Ligar FSM a cleanup **puro** (sem nft real / sem `.86`) |
| sanitização | sem senha/token/JWT/PEM/FP TLS completo/IP de bancada/dump |

## Problema

- `transicionarSessaoF2Fortios("EXECUTING", "PASS")` permitia PASS sem checar allowlist/nft.
- Helper já existia: `avaliarCleanupF2Fortios` / `cleanupF2FortiosCompleto` em `f2-fortios-cleanup-precheck.ts`.

## Decisão

| Opção | Escolha |
|-------|---------|
| API | `transicionarSessaoF2Fortios(from, to, { cleanup?: snapshot })` + helper `podePassarComCleanup(snap)` |
| Fail-closed | Sem snapshot ou residual ≠ 0 → **não** PASS; código `CLEANUP_INCOMPLETE` / `CLEANUP_INCOMPLETE_AFTER_INTERRUPT` |
| Alternativa operacional | Em `EXECUTING`, caller deve ir a `ROLLBACK_REQUIRED` até zeragem |
| Escopo do gate | Qualquer arco → `PASS` (inclui `ROLLBACK_REQUIRED→PASS`) |
| I/O | **Não** fingido: trap nft real / allowlists temporárias continuam fora do módulo |

## Mudanças

| Artefato | Alteração |
|----------|-----------|
| `apps/web/lib/automacao/f2-fortios-live-prerequisites.ts` | `podePassarComCleanup`; 3º arg `opts.cleanup`; doc de fronteira I/O |
| `apps/web/tests/unit/f2-fortios-live-prerequisites.spec.ts` | ciclo feliz + incompleto + interrupt + ROLLBACK |
| `apps/web/tests/unit/f2-fortios-security-negatives.spec.ts` | PASS sem snapshot → `CLEANUP_INCOMPLETE` |
| `apps/web/tests/unit/f2-fortios-write-session.spec.ts` | cast lint residual H-F2-M2 (`as Record<string, unknown>`) |

## Fronteira I/O (explícita)

- Este módulo **só** avalia snapshot declarado (contagens).
- Trap nft, allowlist temporária, restore WRITE e cleanup operacional em `.81`/`.82` (e sessão live `.86`) **continuam** nos runbooks/sessão server-side — fora da FSM pura.
- Unit/typecheck **não** substituem evidência live de trap.

## Gates (fatia · `.82`)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | PASS |
| eslint fatia (+ write-session lint residual) | PASS |
| vitest: live-prerequisites + cleanup-precheck + security-negatives | **41 pass** |
| `gitleaks dir` nos arquivos tocados (1 a 1) | **no leaks found** |
| push | **não executado** |
| mutação `.86` / nft real | **não executada** |

## Confirmações

- [x] Sem push  
- [x] Sem `.86` / nft real nesta tarefa  
- [x] Sem segredo versionado  
- [x] EXTERNAL da fila contínua preservado  
- [x] H-F2-L2 → DONE na fila  
