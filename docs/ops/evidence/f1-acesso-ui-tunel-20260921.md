# F1 — acesso UI via túnel SSH (loopback) · 2026-09-21

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21T17:48Z |
| agente | Agente B — acesso admin e UX de login |
| vm | `lab-a` (`.82`) |
| tip_repo | `1bb40a0` |
| commit | **não** (integrador) |
| push | **não** |

> **Não contém** senha, JWT, token, PEM, cookie/`Set-Cookie`, `.env`, hash Argon2 nem dump bruto.

---

## Declaração de VMs

```text
Autorizadas:
  — lab-a (.82) — Compose web loopback :3000
Proibidas: produção · cliente · Internet · prune · down -v · revelar segredo
```

---

## Veredicto

| # | Check | Resultado |
|---|--------|-----------|
| 1 | Compose `ps` (deploy/compose) | **ok** — openbao/postgres/redis healthy; web+worker Up |
| 2 | Bind web | **127.0.0.1:3000→3000/tcp** (compose + inspect + `ss`) |
| 3 | `GET /api/health` | **200** — `{"status":"vivo"}` |
| 4 | `GET /login` | **200** — HTML ~9 KiB; **sem** impressão de cookie/`Set-Cookie` |
| 5 | Rotação admin via `reset_user_password.sh` | **PENDING_OPERATOR_TTY** (ver evidência irmã) |

---

## 1. Saúde Compose

Diretório: `deploy/compose`. Serviços observados Up (UTC ~17:48):

| Serviço | Estado |
|---------|--------|
| openbao | Up (healthy) |
| postgres | Up (healthy) |
| redis | Up (healthy) |
| web | Up — `127.0.0.1:3000->3000/tcp` |
| worker | Up |

## 2. Bind loopback

| Fonte | Observação |
|-------|------------|
| `docker-compose.yml` | `ports: ["127.0.0.1:3000:3000"]` |
| `docker compose ps` / inspect | `HostIp=127.0.0.1`, `HostPort=3000` |
| `ss -ltnp` | `LISTEN … 127.0.0.1:3000` |

A UI **não** está publicada em `0.0.0.0:3000`. Acesso remoto esperado só por túnel SSH para o loopback da VM.

## 3. Túnel (operador)

No workstation do operador:

```bash
ssh -N -L 3000:127.0.0.1:3000 ubuntu@10.0.2.82
```

Depois, no browser local:

```text
http://127.0.0.1:3000/login
```

Health local na VM (já validado): `http://127.0.0.1:3000/api/health` → **200**.

## 4. `/login` (sem cookies)

| Item | Valor |
|------|--------|
| método | `GET` |
| URL | `http://127.0.0.1:3000/login` |
| status | **200** |
| `Content-Type` | `text/html; charset=utf-8` |
| corpo | ~9072 bytes |
| cookies / `Set-Cookie` | **não impressos** nesta evidência |

Login autenticado com senha nova permanece **pendente** até o operador completar o TTY de rotação.

## 5. Ligação com rotação admin

Ver `docs/ops/evidence/f1-admin-password-rotation-20260921.md` — resultado **PENDING_OPERATOR_TTY**. Nesta sessão do agente: `stdin` não-TTY; `os.open('/dev/tty')` → **FAIL** (errno 6). Política: sem senha por argv/env/arquivo/heredoc/chat.

---

## Proibido neste arquivo

Senha, hash, cookie de sessão, JWT, token, `.env`, FP TLS completo, dump bruto.
