# Implementation Plan: Hardening de Produção e Experiência de Acesso (Incremento 4.1)

**Branch**: `feature/inc41-hardening-producao-acesso` · **Data**: 2026-09-05 · **Spec**: [spec.md](./spec.md)

## Decisões PM (2026-09-05)

| Tema | Decisão |
|---|---|
| D1 Login HTTP | Navegador: `303` + `Location`. API: `204` sem corpo. Proibido `204+Location` como redirect de browser. |
| D2 Zero pares | Sessão válida + estado sem escopo; sem leak de outras orgs. |
| D3 B-017 | Restore de dump validado no volume novo; não volume vazio em persistente. |
| D4 B-004 | Drill mensal em clone efêmero isolado (VM Linux); evidência sanitizada; Operador de Plataforma assina. |
| D5 B-019 | Adendo à ADR-0018. |
| D6 Docs | Materializar specs + ADR-0027 neste commit de planejamento. |
| D7 W5/W6 | Sem pré-autorização; confirmação explícita na execução. |
| Extra | W5 só após W4 ciclo corrente + T0 retido; W6 ≠ mesmo dia que W5. |

## Summary

O Incremento 4.1 entrega **hardening operacional** (backup/restore exercitado, bootstrap PG correto, INPUT em `netops-data0`) e **experiência de acesso** (redirect pós-login, P0 `erro_interno`, quickstart/bootstrap), desbloqueando promoção/piloto persistente sem expandir produto para LLM real ou automação.

**Este commit**: somente artefatos de planejamento. Implementação e execução W4–W6 ficam para subtarefas futuras após aprovação de execução.

## Pacotes W1–W6

```mermaid
flowchart TD
  W1[W1 Quickstart health + bootstrap]
  W2[W2 P0 erro_interno]
  W3[W3 B-005 redirect]
  W4[W4 B-004 drill]
  W5[W5 B-017 recreate]
  W6[W6 B-019 data0 INPUT]

  W2 --> W3
  W4 --> W5
  W1 -.-> W2
  W1 -.-> W4
```

| Pacote | Escopo | Confirmação especial |
|---|---|---|
| W1 | Docs `/api/health`; bootstrap admin | Não |
| W2 | try/catch → `erro_interno` login + GET scope | Não |
| W3 | Contrato + UI B-005 (D1/D2) | Não |
| W4 | Drill mensal clone efêmero; evidência | Ambiente de drill |
| W5 | Recreate volume + restore dump | **Explícita**; após W4+T0 |
| W6 | INPUT `netops-data0` | **Explícita**; **≠ dia W5** |

## Technical Context

- **Docs / contratos**: esta pasta + ADR-0027 + adendo ADR-0018.
- **Código futuro (fora deste commit)**: rotas `apps/web/app/api/auth/login`, `session/scope`; UI login/sem-escopo; scripts maintenance; `deploy/host-firewall`.
- **Data-model**: sem entidades de domínio novas — ver [data-model.md](./data-model.md).
- **Gates**: typecheck/lint/unit/contract locais; integração, isolation, drill **somente** `ubuntu@10.0.2.10` quando autorizados.
- **Referência recuperação**: `deploy/compose/maintenance/RECOVERY.md`.

## Detecção navegador vs API (D1)

Contrato (implementação futura) deve distinguir de forma explícita e testável, por exemplo:

- Navegador / form HTML / header dedicado de cliente browser → **303** + `Location`.
- Cliente programático (Accept JSON típico de API, ou ausência do sinal de browser) → **204**.

**Não** emitir `204` com `Location` esperando que o browser navegue.

Destinos `Location` (paths lógicos; ajustar aos rotulos reais da app na implementação):

| Pares | Destino |
|---|---|
| 1 | Home do escopo ativo (par único) |
| N | Seletor de escopo (`/escopo` ou equivalente) |
| 0 | Estado sem escopo (`/sem-escopo` ou equivalente) |

## Rollback (resumo)

| Pacote | Rollback |
|---|---|
| W1–W3 | Reverter commits web/docs |
| W4 | N/A em clone; não apontar ao volume de produção |
| W5 | Restaurar a partir de T0 retido |
| W6 | Restaurar ruleset versionado pré-change |

Proibido no rollback: prune, apagar T0, force-push.

## Fora de escopo deste plano

LLM real, AWX, automação, mudanças em equipamento, execução de W5/W6 neste marco de docs.

## Rastreabilidade

- Spec FR-001–FR-008 · SR-041-* · SC-001–SC-006
- Backlog B-004, B-005, B-017, B-019
- ADR-0027 · Adendo ADR-0018
