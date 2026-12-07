# ADR-0027 — Bootstrap PostgreSQL sem superusuário de runtime

**Status**: Aceita · **Data**: 2026-09-05 · **Aceite PM**: 2026-09-05 · **Escopo**: Incremento 4.1 (B-017)

## Contexto

A migração 0018 rebaixa `netops_owner` a `NOSUPERUSER` / `NOBYPASSRLS` e funciona em **volume novo**
com `POSTGRES_USER=netops_boot` (harness de teste).

Na instalação persistente da VM de validação, o volume nasceu com `POSTGRES_USER=netops_owner`.
Nesse caso `netops_owner` é o papel bootstrap do cluster (`oid = 10`). O PostgreSQL **recusa**
remover `SUPERUSER` do bootstrap. A 0018 **para com erro explícito** — meia aplicação seria pior.

Classificação de produto (2026-08-30): **bloqueador de promoção e implantação persistente**;
**não** bloqueia desenvolvimento. Nenhum serviço de runtime usa `netops_owner` (`web` → `netops_app`).

Recriar o volume é destrutivo. Decisão anterior: não recriar sem backup validado e aprovação
explícita (ver B-004 / `RECOVERY.md`).

## Decisão

1. **Instalações novas** continuam com `POSTGRES_USER=netops_boot` (já refletido em compose/env de exemplo).
2. **Instalações legadas persistentes** migram assim:
   1. Drill de restore **B-004 aprovado no ciclo corrente** (D4).
   2. Backup **T0** (PG + cofre conforme `RECOVERY.md`) **validado e retido**.
   3. **Confirmação explícita** do responsável **no momento** (D7) — o planejamento **não** pré-autoriza.
   4. Recriar volume (`compose down -v` ou equivalente nomeado na confirmação).
   5. Subir com `POSTGRES_USER=netops_boot`.
   6. **Restaurar dump lógico validado** no volume novo (**D3**). **Não** usar volume vazio como
      estratégia em ambiente persistente.
   7. Aplicar migrações (0018 completa).
   8. Assert `pg_roles`: `netops_owner` com `rolsuper = false` e `rolbypassrls = false`; app sobe
      como `netops_app`.
3. **W6 (B-019) não no mesmo dia civil** que esta operação (W5).

## Alternativas rejeitadas

- Deixar SUPERUSER “porque ninguém usa” — promoção não pode depender de disciplina humana.
- Tentar `ALTER ROLE … NOSUPERUSER` no bootstrap — PostgreSQL recusa.
- Volume vazio + só reprovisionar em persistente — rejeitado (D3).

## Consequências

- Downtime na janela W5; risco assimétrico se T0 for perdido — **reter T0** até smoke estável.
- Rollback: restaurar a partir de T0.
- Desenvolvimento / harness com volume novo permanece no caminho já correto.

## O que esta ADR NÃO autoriza

- Executar recreate, `down -v`, prune ou alteração de volume **neste commit de documentação**.
- Pré-autorização permanente de W5.
- Leitura de segredo pela aplicação ou mudança de modelo de papéis além do 0018.

## Rastreabilidade

- Backlog **B-017**, **B-004** · Spec 0041 FR-001–FR-003, FR-008 · SC-001–SC-002 · Tasks T740–T753
