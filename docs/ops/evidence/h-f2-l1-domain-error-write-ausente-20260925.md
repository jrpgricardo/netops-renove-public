# H-F2-L1 — DomainError `f2_fortios_write_ausente` (status único)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| tarefa | **H-F2-L1** (C-F2-L1 do parecer Agente C) |
| VM | `lab-a` `.82` |
| tip_partida | `6eb4057` (rebase implícito sobre Docs-E1b `d59e400` / tip `650237a`) |
| status_escolhido | **409** |
| escopo | alinhar create sessão F2 Forti ↔ `precheckToDomainError` |
| sanitização | sem senha/token/JWT/PEM/FP TLS completo/IP de bancada/dump |

## Problema

- `criarSessaoEscritaF2Fortios` lançava `DomainError(400, "f2_fortios_write_ausente")`.
- `precheckToDomainError` **não** declarava o código → caía no default **409**.
- Assimetria create vs precheck (parecer `f2-security-parecer-codigo-20260925.md` C-F2-L1).

## Decisão de status: **409**

| Fonte | Achado |
|-------|--------|
| OpenAPI v3 `createF2FortiosWriteSession` | `"400"` só lista `requisicao_malformada` / `f2_fortios_backup_ref_obrigatorio`; `"409"` já cobre pré-condição de estado (`alvo_nao_laboratorio`). Código **não** está no enum `ErrorCode` (UI-only, como `credencial_write_ausente`). |
| Paridade CML | `credencial_write_ausente` → **409** no mapa `precheckToDomainError`. |
| Preferência da tarefa | se ambíguo: mesmo status create+precheck; preferir **409** (pré-condição / conflito de estado). |

**Escolha:** **409** em create e no mapa explícito — não 400.

## Mudanças

| Artefato | Alteração |
|----------|-----------|
| `apps/web/lib/automacao/precheck.ts` | entrada `f2_fortios_write_ausente: 409` |
| `apps/web/lib/automacao/f2-fortios-write-session.ts` | create: `DomainError(409, …)` |
| `specs/.../api-automacao-governada-v3.yaml` | `"409"` documenta também `f2_fortios_write_ausente` |
| testes unit + contract + negativos | cobrem mapa 409 e create 409 |

## Gates (fatia · `.82`)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | PASS |
| `pnpm --filter web lint` | PASS |
| vitest fatia (write-session + precheck-lab + security-negatives + awx-real-contract) | **79 pass** |
| `gitleaks dir` nos arquivos tocados | **no leaks found** |
| push | **não executado** |

## Confirmações

- [x] Sem push  
- [x] Sem `.86` / mutação EXTERNAL live  
- [x] Sem segredo versionado  
- [x] EXTERNAL da fila contínua preservado  
