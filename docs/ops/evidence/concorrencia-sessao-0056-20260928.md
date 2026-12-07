# Concorrência de sessão F2 e upgrade 0056 — 2026-09-28

Campanha offline pós-0056. Sem I/O live, sem cofre, sem push.

## Defeito

Duas criações simultâneas de sessão F2 Forti ou CML no mesmo device passam o `SELECT` de sessão ativa. O índice único parcial (`0056` Forti, `0055` CML) rejeita a segunda com Postgres `23505`. Sem mapeamento, `withRequestContext` devolvia HTTP 500 `erro_interno`.

## Correção

`criarSessaoEscritaF2Fortios` e `criarSessaoEscritaF2CmlIosxe` capturam só `23505` e lançam `DomainError` 409 (`f2_fortios_sessao_ativa_existente` / `cml_sessao_ativa_existente`). A transação aborta; não há auditoria na perdedora. Códigos já estavam no OpenAPI v3.

## Provas locais

- Unidade: `f2-fortios-write-session.spec.ts` e `automacao-f2-cml-iosxe-write-session.spec.ts` (49 testes) e suíte `test:unit` 1185.
- Banco efêmero: duas inserções paralelas `ativa` no mesmo device — uma `23505`, uma linha; revogação libera nova sessão; reaplicação do SQL `0056` é no-op (`migrations-0050-0054-catalog.spec.ts`, 12 testes).
- Migrador oficial: diretório sem `0056_` e depois o diretório completo aplica só `0056_f2_fortios_one_active_session.sql`; índice `automation_f2_fortios_write_session_one_active_device` é UNIQUE com predicado `ativa` (`migrate-idempotente.spec.ts`).

## Gates em `.82` (antes do commit)

| Gate | Resultado |
|---|---|
| typecheck | exit 0 |
| lint | exit 0 |
| unit | 1185 passed |
| contract | 340 passed |
| integração efêmera (catalog + migrador) | 13 passed |
| trace:check | 7 passed |
| worker gates.sh | ruff ok; pytest 394 passed, 1 skipped; global 94%; connectors 91%; devices 95% |
| hash_playbooks.sh --check | 14 playbooks OK |
| E2E/axe `.81` | não executado — sem mudança de UI/browser |
