# Evidência — Fase C2 semântica comum de conectores (2026-09-25)

| Campo | Valor |
|-------|-------|
| Branch | `feature/connectors-hardening` |
| Worktree | `/opt/netops/worktrees/wt-camp-c2-conn` |
| Host | `lab-a` (`.82`) |
| Escopo | Refactor semântica comum CML / IOS-XE / Forti / RouterOS — **sem** live `.85`/`.86`, **sem** segredos, **sem** push |

## Parecer (divergências → ação)

| Tema | Antes | Ação C2 |
|------|-------|---------|
| Fingerprint TLS | Triplicado em `cml` / `fortios` / `routeros` | Extraído para `tls_identity.fingerprint_tls` (aliases `_fingerprint_tls` preservados) |
| Anti-TOFU gate | Lógica repetida; RouterOS autenticava antes do pin (remap só na web) | `host_identity_gate` + RouterOS alinhado a F1 (pending sem autenticar) |
| IOS-XE observe FP | Lacuna: pending sem `observed_fingerprint` | Observa via `fingerprint_ssh` **sem** autenticar |
| Forti SSH pending | Devolvia FP **TLS** no caminho SSH | Observa FP **SSH**; kind=`ssh` |
| Discovery `partial` | IOS-XE/`RouterOS` forçavam `False` | `partial` por campos de identidade ausentes (paridade Forti) |
| Sanitização devices vs connectors | Regex vs allowlist — modelos distintos (ADR) | **Sem mudança** — deliberado |
| Sessão / rollback / cleanup WRITE | SC-134 / F2 playbooks — fora do validate RO | **NEXT** documental (não refactor C2) |
| Junos anti-TOFU | Ainda autentica sem pin (como RouterOS pré-C2) | **NEXT** — fora das 4 plataformas do escopo C2 |

## Gates (fatia worker)

```
ruff check .     OK
mypy             OK
pytest           392 passed, 1 skipped
coverage global  94.17% (≥90%)
piso devices     94%
piso connectors  91%
```

Comando: `PATH=…/apps/worker/.venv/bin:$PATH ./gates.sh` em `apps/worker`.

## Não feito (fora de escopo / EXTERNAL)

- Live CML/Forti / SC-FTG-W / reseed RO / SoD executor
- Unificar dataclass `Resultado*` das plataformas
- Alinhar Junos ao gate SSH comum
- Refactor playbooks rollback/cleanup F2 (sessão WRITE)
- Merge/push

## Campanha

Fase C2 **não** encerra a campanha. Ver fila `docs/ops/evidence/campanha-fila-continua-20260925.md`.
