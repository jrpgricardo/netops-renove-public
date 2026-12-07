# F1 — estado Git real (auditoria somente leitura) — 2026-09-21

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21 |
| vm | `lab-a` (lab) |
| modo | **somente leitura** — sem commit, sem push, sem fetch |
| branch | `main` |
| HEAD_short | `1bb40a0` |
| HEAD_full | `1bb40a0da26cb3a130147df9ed09d5b90c2d0104` |
| HEAD_subject | `docs(f1): fechar sessões RO CML e FortiGate no laboratório` |
| HEAD_committer | 2026-09-21 17:09:31 +0000 |
| origin/main_short | `b2c4018` |
| origin/main_full | `b2c4018f69d51f94d183c30abe68f824e50cff99` |
| ahead | **109** (`origin/main..HEAD`) |
| behind | **0** |
| working_tree | **clean** (0 modified, 0 untracked versionáveis) |

> Sem senhas, tokens, JWT, PEM, `.env`, dumps, FP completo ou IP de bancada. Inventário de VM só por hostname/função oficial.

## Tip vs evidências (hashes verificados em `git rev-parse`)

Todos os hashes abaixo existem no objeto store e são ancestrais de `HEAD` (incl. `HEAD` = si mesmo).

| Documento | Tip declarado | Relação com HEAD atual |
|-----------|---------------|-------------------------|
| `f1-ciclo-noturno-desenvolvimento-20260921.md` | tip_final `6bd2cd0`; ahead_origin **106** | `6bd2cd0` = HEAD~3; ahead agora **109** — coerente com o momento do ciclo; **desatualizado** como tip corrente |
| `f1-fechamento-sessoes-ro-20260921.md` | tip_base_sessoes `5ad7314` | `5ad7314` = HEAD~1; o próprio fechamento foi commitado em `1bb40a0` **sobre** essa base — coerente |
| `f1-cleanup-pos-sessoes-20260921.md` | tip_repo `5ad7314` | idem — tip das sessões, não do commit de fechamento |
| `f1-admin-password-rotation-20260921.md` | tip `5ad7314` | idem |
| `b038-f1-cml-20260921.md` | “pós `ecb6c36`” | `ecb6c36` = HEAD~2 — relativo, coerente |
| `b038-f1-forti-20260921.md` | “pós rebuild Compose” (sem hash) | sem divergência de hash |
| ciclo noturno | tip_inicial `54e95f5`; ancestor_nao_tip `76a5335` | ambos ancestrais; `76a5335` ≠ tip (como o doc já afirma) |

**Conclusão tip:** tip **real** do repo = `1bb40a0`. Docs de sessão/cleanup citam `5ad7314` de propósito (base das sessões RO). Ciclo noturno ainda aponta tip_final/`ahead` do fim da noite — histórico válido, não tip atual.

## Working tree e sensíveis

| Item | Estado |
|------|--------|
| dirty / staged | nenhum |
| untracked versionável | 0 |
| `secrets/` | **gitignored** (`.gitignore:25`); `git ls-files secrets/` = **0**; diretório existe (conteúdo **não** lido) |
| evidências F1/B038 20260921 | **tracked** em `1bb40a0` / commits anteriores |
| PKI / `.env` Compose / caches | ignorados (`!!` em `git status --ignored`) — esperado |

Snapshot de conversa anterior com `M`/`??` em docs F1: esses paths estão no commit `1bb40a0`; working tree limpa agora.

## Cadeia recente (sanitizada)

```
1bb40a0  docs(f1): fechar sessões RO CML e FortiGate no laboratório   ← HEAD
5ad7314  docs(f1): evidência SC-CML-R e SC-FTG-R após aliases RO
ecb6c36  docs(f1): relatório do ciclo noturno de desenvolvimento
6bd2cd0  test(f1): re-coverage pós-integração noturna                 ← tip_final ciclo noturno
```

## Não feito nesta auditoria

- commit / push / fetch / amend
- leitura de `secrets/`, `.env`, PEM, JWT
- merge ou alteração de branch
