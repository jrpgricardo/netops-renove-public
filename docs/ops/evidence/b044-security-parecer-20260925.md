# B-044 — Parecer de segurança SC-134 device_id fail-closed — 2026-09-25

| Campo | Valor |
|-------|-------|
| item | B-044 |
| commits | `1feb2d9`, `f32b076` (main) |
| parecer | **Aprovado com ressalvas** |
| WRITE RouterOS | permanece revogada — sem SC-134 live |
| segredos | nenhum neste stub |
| revisor | Agente B3 (campanha fila contínua) |

## Conclusão

Remediação fail-closed: create exige `device_id`; match live só UUID exato;
linhas históricas `device_id` NULL não autorizam execute/rollback HW nem live precheck.

## Controles verificados

| Controle | Status |
|----------|--------|
| RLS org/env (0048) | OK — inalterado |
| RBAC sessão | OK — `automation.window.manage` / read |
| Auditoria fail-closed | OK — mesma transação INSERT/UPDATE |
| SoD planos | OK — inalterado (ADR-0039) |
| Match live por device | OK — sem sessão global |
| NULL histórico | OK — inerte para HW |

## Achados medium+

Nenhum na fatia SC-134.

## Ressalvas (não bloqueantes)

1. **EXTERNAL — F2 CML / FortiOS:** `device_id` opcional / match global ainda aberto (mesma classe pré-B-044); backlog separado — fora do escopo SC-134.
2. **Operacional:** linhas históricas NULL podem confundir listagem; revogação admin ou migration NOT NULL futura é higiene, não bypass.
3. **Opcional:** SELECT `device` sob RLS no create; NOT NULL em migration futura explícita.

## Referências

- `docs/ops/evidence/b044-sc134-device-id-fail-closed-20260925.md`
- `docs/backlog.md` § B-044
