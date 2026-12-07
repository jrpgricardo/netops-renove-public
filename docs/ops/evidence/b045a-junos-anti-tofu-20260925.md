# Evidência — B-045a Junos anti-TOFU (2026-09-25)

| Campo | Valor |
|-------|-------|
| Host | `lab-a` (`.82`) |
| Escopo | `junos.py` — `gate_ssh_sem_pin` + observe FP SSH sem autenticar |
| Paridade | IOS-XE / C2 (`host_identity_gate`) |
| Segredos | nenhum · sem live · sem push |

## Mudança

Sem pin SSH conhecido → `host_identity_pending`; observa fingerprint via `fingerprint_ssh` **sem** chamar `conectar_ssh`. Com pin, divergência continua via `conectar_ssh` → `host_identity_untrusted`.

## Gates

```
ruff check .     OK
mypy             OK
pytest           394 passed, 1 skipped
coverage global  94.31% (≥90%)
piso devices     95%
piso connectors  91%
```

Comando: `PATH=…/apps/worker/.venv/bin:$PATH ./gates.sh` em `apps/worker`.

## Backlog

`docs/backlog.md` · B-045a → **DONE** · residual B-045b/c.
