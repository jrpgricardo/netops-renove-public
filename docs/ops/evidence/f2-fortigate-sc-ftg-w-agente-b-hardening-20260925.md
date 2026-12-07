# Agente B — Hardening SC-FTG-W (2026-09-25)

**Veredito:** testes fail-closed expandidos · **sem** bypass live · **sem** I/O `.86` · **sem** push  
**Tip base integrado:** pós-`bf6b11d` / commit Integrator desta fatia

## Cobertura adicionada (unit)

| Bloqueio | Artefato |
|----------|----------|
| RO vault / metadata | create-preflight · session-guards · live-prerequisites |
| WRITE == RO / WRITE ausente | create-preflight |
| SoD / janela / sessão expirada | live-prerequisites · session-guards · write-session |
| TLS / HI drift | live-prerequisites (já pin; sem auto-aceite) |
| hash divergente / formato inválido | session-guards · create-preflight |
| HW não homologado | create-preflight |
| device diverge no execute | automacao-execute-w7 |
| binding WRITE / rollback | automacao-rollback-w8 · write-session · cleanup-precheck |
| flags otimistas create | create-preflight (`f2_fortios_go_implicito_proibido` / WRITE) |

## Contrato

`api-automacao-governada-v3.yaml` — 409 documenta HW/hash diverge e GO implícito proibido (sem expandir mutadores).

## Confirmações

- [x] Sem leitura de valor de cofre
- [x] Sem job AWX / mutação Forti / CML / RouterOS / RB5009 / Proxmox / produção
- [x] Sem push
