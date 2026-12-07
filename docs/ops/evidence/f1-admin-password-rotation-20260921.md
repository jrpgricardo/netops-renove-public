# F1 — rotação de senha admin pós-sessões RO (2026-09-21)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21T17:48Z |
| vm | `lab-a` (.82) |
| alvo | `admin@renove.test` |
| resultado | **PENDING_OPERATOR_TTY** |
| tip | `1bb40a0` |
| agente_recheck | Agente B — acesso admin / UX login |

## Contexto

Durante SC-CML-R / SC-FTG-R a senha de `admin@renove.test` foi substituída por valor **efêmero de sessão** (não versionado, não ecoado). O operador precisa redefinir via TTY.

## Recheck TTY (2026-09-21T17:48Z)

| Check | Resultado |
|-------|-----------|
| device node `/dev/tty` | presente |
| `sys.stdin.isatty()` (agente) | **False** |
| `os.open('/dev/tty', O_RDWR)` (agente) | **FAIL** — `OSError` errno **6** (sem controlling TTY) |
| wrapper `./db/maintenance/reset_user_password.sh` | exige TTY; sem argv; segredo só via `/dev/tty` no processo Node |

Conforme política: **não** automatizar senha por argv/env/arquivo/heredoc/chat. Script oficial permanece:

```bash
cd /opt/netops/app
./db/maintenance/reset_user_password.sh
```

(segredo só no TTY, sem eco). Executar em **terminal interativo SSH** do operador (não no agente sem TTY).

## Validação sem segredo

| Teste | Resultado |
|-------|-----------|
| Compose + `GET /api/health` | **200** (`vivo`) — ver evidência túnel |
| `GET /login` | **200** — sem cookie/`Set-Cookie` impresso |
| Login interativo com nova senha | **pendente** (aguarda TTY do operador) |

## Após o operador concluir o TTY

1. Em SSH interativo: `./db/maintenance/reset_user_password.sh`
2. Validar login manual na UI via túnel (`http://127.0.0.1:3000/login`) — não colar senha em chat/git.
3. Atualizar este artefato: `resultado=pass` + data UTC da confirmação.

## Relacionados

- `docs/ops/evidence/f1-acesso-ui-tunel-20260921.md` — Compose, bind loopback, túnel, `/login`.

## Proibido neste arquivo

Senha, hash Argon2, cookie de sessão, JWT, token, `.env`.
