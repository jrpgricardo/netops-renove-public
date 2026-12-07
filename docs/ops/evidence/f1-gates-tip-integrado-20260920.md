# F1 — gates base no tip integrado (2026-09-20 / 2026-09-21)

| Campo | Valor |
|-------|--------|
| tip | `54e95f5` (`docs(f1): registrar converge clean 0046/0047 na reconciliação`) |
| ancestor_e2e | `76a5335` (`test(f1): revalidar E2E axe no tip integrado`) — **não é tip** |
| host | `lab-a` (`.82`) |
| worktree_docs | `/opt/netops/worktrees/wt-f1-hygiene` (`feature/f1-main-hygiene`) |
| execução_gates | `/opt/netops/app` @ mesmo tip `54e95f5` (node_modules local; worktree sem `node_modules`) |
| push | **não** |
| execução_utc | `2026-09-21T03:19Z`–`03:20Z` |

> Sem senhas, tokens, JWT, PEM, `.env`, dumps ou IP sensível além do inventário oficial.

---

## Tip vs ancestor

| Hash | Papel | Mensagem |
|------|--------|----------|
| `54e95f5` | **tip real** | docs(f1): registrar converge clean 0046/0047 na reconciliação |
| `6b6c0c5` | docs (entre E2E e tip) | docs(f1): relatório final reconciliação e abertura RO |
| `76a5335` | **ancestor** (E2E) | test(f1): revalidar E2E axe no tip integrado |

`git merge-base --is-ancestor 76a5335 54e95f5` → verdadeiro. Histórico **não** reescrito.

---

## Gates executados

| Gate | Comando | Exit | Resultado |
|------|---------|------|-----------|
| Typecheck | `pnpm --filter web typecheck` | **0** | **pass** (após correção `selectOption("fortios")`; revalidado tip+fix) |
| Lint | `pnpm --filter web lint` | **0** | **pass** |
| Unit | `pnpm --filter web test:unit` | **0** | **pass** — 85 files / 750 tests |
| Contract | `pnpm --filter web test:contract` | **0** | **pass** — 15 files / 319 tests |
| Trace | `pnpm --filter web trace:check` | **0** | **pass** — 7 tests |
| Segredos | `gitleaks dir . --no-banner` | **0** | **pass** — no leaks found |

### Typecheck — correção

- Falha inicial: `.selectOption(/fortios/i)` (RegExp) em `f1-readiness.spec.ts`  
- Correção: `.selectOption("fortios")` — typecheck revalidado **exit 0**

---

## `/speckit.converge` 0046 + 0047

| Spec | Outcome | `tasks.md` |
|------|---------|------------|
| `0046-lab-cml-iosxe-leitura` | **converged / clean** | **inalterado** (byte-for-byte) |
| `0047-lab-fortios-leitura` | **converged / clean** | **inalterado** (byte-for-byte) |

Lacunas RO (`PENDING_AUTH` / aliases) e I/O de sessão **já constam** como tasks abertas (`T1310+`, `T1340+`). Sem Phase Convergence append. Código connector (`cml.py`, `iosxe.py`, `fortios.py`) presente; bloqueio restante é operacional (alias/auth), não gap de spec não taskado.

---

## Confirmações

- Sem push  
- Sem rewrite de histórico  
- Sem segredo versionado  
- Docs/evidências de tip errado (`76a5335` como tip) reconciliados factualmente para `54e95f5`
