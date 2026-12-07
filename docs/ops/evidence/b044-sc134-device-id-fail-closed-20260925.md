# B-044 — SC-134 sessão escrita: `device_id` fail-closed — 2026-09-25

| Campo | Valor |
|-------|-------|
| item | B-044 |
| host | lab-a (lab) |
| branch | `feature/b044-sc134-device-id` |
| WRITE RouterOS | **permanece revogada** — sem SC-134 live |
| segredos | nenhum versionado |

## Causa raiz (factual)

1. Migration `0048` permite `device_id` **nullable**.
2. `criarSessaoEscritaSc134` só rodava baseline T1285 **se** `device_id` fosse informado.
3. `carregarSessaoEscritaAtiva` casava `device_id IS NULL` (sessão “global”) com qualquer
   dispositivo no execute/rollback HW.

Não é cross-tenant (RLS org/env + RBAC `automation.window.manage`). Bypass relativo ao
controle T1285 (baseline por device).

## Remediação

| Camada | Mudança |
|--------|---------|
| Domínio | create exige `device_id`; match live só `device_id = :uuid` |
| API | Zod `device_id: uuid` obrigatório |
| Contrato | OpenAPI v3 + delta 0045 — `device_id` required |
| DB | **sem** migration reescrevendo histórico; coluna permanece nullable |
| Auditoria / RLS / SoD | inalterados |

## Gates (fatia) — 2026-09-25 lab-a

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | pass |
| `pnpm --filter web lint` | pass |
| unit `automacao-sc134-write-session` + `sc134-lab-baseline` | 25 pass |
| unit execute T1265 | pass |
| `pnpm --filter web test:contract` | 330 pass |
| `gitleaks` (arquivos tocados) | no leaks |

HEAD: `5aac8d5` · branch `feature/b044-sc134-device-id` · **sem push**.

## EXTERNAL (fora desta remediação)

- Sessões F2 CML / FortiOS ainda aceitam `device_id` opcional (padrão similar; fora B-044).
- B-037-E3 WRITE offline; sem reabrir SC-134 live.
- Coluna `device_id` nullable no PG (histórico); endurecer NOT NULL exigiria migration
  explícita + inventário de linhas nulas (decisão futura, não bloqueante).
