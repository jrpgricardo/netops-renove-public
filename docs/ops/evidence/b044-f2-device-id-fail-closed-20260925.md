# B-044-F2 — sessões F2 CML/Forti: `device_id` fail-closed — 2026-09-25

| Campo | Valor |
|-------|-------|
| item | B-044-F2 |
| host | lab-a (lab) |
| branch | `main` |
| `.86` / SC-FTG-W live | **não** tocado |
| segredos | nenhum versionado |

## Causa raiz (factual)

Mesmo padrão B-044 (SC-134), nas sessões F2:

1. Colunas `device_id` nullable em `automation_f2_cml_iosxe_write_session` e
   `automation_f2_fortios_write_session`.
2. `criarSessaoEscritaF2CmlIosxe` / `criarSessaoEscritaF2Fortios` aceitavam `device_id`
   omitido.
3. `carregarSessaoEscritaF2Ativa` / `carregarSessaoEscritaF2FortiosAtiva` casavam
   `device_id IS NULL` (sessão “global”) com qualquer dispositivo no execute/rollback HW.

Não é cross-tenant (RLS org/env + RBAC `automation.window.manage`). Bypass relativo à
amarração da sessão ao device alvo.

## Remediação

| Camada | Mudança |
|--------|---------|
| Domínio | create exige `device_id`; match live só `device_id = :uuid` |
| API | Zod `device_id: uuid` obrigatório (rotas F2 CML + Forti) |
| Contrato | OpenAPI v3 — `device_id` required nas duas rotas POST |
| DB | **sem** migration reescrevendo histórico; coluna permanece nullable |
| Auditoria / RLS / SoD | inalterados |

## Gates (fatia) — 2026-09-25 lab-a

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | pass |
| `pnpm --filter web lint` | pass |
| unit F2 CML + Forti write-session | 40 pass |
| `gitleaks` (arquivos tocados, dir isolado) | no leaks |

HEAD: `d2b376d` · **sem push**.

## EXTERNAL (fora desta remediação)

- B-037-E3 WRITE RouterOS offline; sem reabrir SC-134 live.
- SC-FTG-W live / `.86` / GO_REAL_SESSION (pré-reqs EXTERNAL da campanha).
- Coluna `device_id` nullable no PG (histórico); endurecer NOT NULL exigiria migration
  explícita + inventário de linhas nulas (decisão futura, não bloqueante).
