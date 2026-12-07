# F1 — retomada pós-reboot (2026-09-20)

**Causa:** queda de energia / reboot das VMs lab (uptime ~2 min no reinício).  
**VM:** `lab-a` (.82) · tip final `a8198f6`

## Ações

| Passo | Resultado |
|-------|-----------|
| Docker Engine | ativo |
| `docker compose up -d` (sem `-v`) | postgres/openbao/redis/web/worker **healthy/up** |
| OpenBao storage | **inmem** — KV `secret/` vazio após restart (esperado) |
| Aliases F1 CML/Forti | **ausentes** → `PENDING_AUTH` |
| Credenciais PG | `b5009-lab-ro` ativa · `rb5009-lab-write` revogada (metadata) |
| Cofre vs PG | paths RouterOS **sem** metadata no KV pós-reboot — **reseed RO RouterOS** antes de nova leitura |
| Sync `.80` | worktree `f1-coverage` → tip via git bundle |
| coverage:gate `.80` | **pass** `EXIT:0` |
| E2E F1 `.81` | **pass** (1 passed) após fix strict mode + asserção WRITE |
| Compose host `.81` `.env` | **ausente** — E2E usou Testcontainers (`prepare.ts`); não copiar `.env` de outra VM |

## Proibido neste arquivo

Senhas, tokens, `.env`, dump KV, FP completo, IP além do inventário oficial.
