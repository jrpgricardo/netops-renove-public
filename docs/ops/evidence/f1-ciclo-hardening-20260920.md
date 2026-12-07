# F1 — ciclo endurecimento CML/Forti (2026-09-20)

**Escopo:** código + specs + UX readiness · **sem** sessão RO autenticada em `.85`/`.86`  
**VM:** `lab-a` · worktrees isolados · integração local em `main`  
**Push:** não

## Sessões RO

| Gate | Resultado | Motivo |
|------|-----------|--------|
| SC-CML-R | **bloqueada** | alias JWT RO ausente no OpenBao operacional |
| SC-FTG-R | **bloqueada** | alias `api_token` RO ausente |
| Allowlist temporária | **não aplicada** | pré-condição de sessão não cumprida |
| I/O autenticado | **zero** | sem credencial RO válida cadastrada |

## Entregue em código (simuladores/unit)

- CML: máquina de estados validate, discovery parcial, catálogo `0050`, só GET
- FortiOS: anti-TOFU HTTPS, classificação canônica, parser+vdom, sanitize Authorization
- UX: painel readiness F1, copy sem WRITE/AWX
- Specs 0046/0047 formalizadas (PENDING_AUTH)

## Residual segurança (integrador)

- Fail-closed: pin conhecido + FP TLS não observável → `host_identity_pending` (CML + Forti HTTPS)
- Forti SSH sem pin → `host_identity_pending`

## Proibido neste arquivo

Token, JWT, senha, PEM, FP completo, IP de bancada, dump.
