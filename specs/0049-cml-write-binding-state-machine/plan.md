# Implementation Plan: Binding WRITE temporário CML

**Branch**: `0049-cml-write-binding-state-machine` | **Date**: 2026-09-28 | **Spec**: `specs/0049-cml-write-binding-state-machine/spec.md`

## Summary

A decisão pura `decidirBindCml` separa RO de repouso, WRITE persistente e WRITE temporário. `executePlan` e `dispararRollback` chamam `withF2CmlIosxeWriteBindingAutorizado` só para slug HW CML. A migration 0055 guarda o estado na sessão e impede duas sessões ativas no mesmo device.

## Technical Context

**Language/Version**: TypeScript no app web  
**Storage**: coluna na `automation_f2_cml_iosxe_write_session`  
**Testing**: vitest unitário e contrato OpenAPI  
**Constraints**: sem CML live, sem cofre, sem mudança no trap Forti

## Project Structure

### Source

- `apps/web/lib/automacao/f2-cml-write-binding-fsm.ts`
- `apps/web/lib/automacao/f2-cml-write-binding-auth.ts`
- `apps/web/lib/automacao/precheck.ts`
- `apps/web/lib/automacao/execute.ts`
- `apps/web/lib/automacao/rollback.ts`
- `db/migrations/0055_f2_cml_write_binding_state.sql`

## Decisão

O pré-check fora da janela aceita RO e recusa WRITE. Dentro da janela, o flag `cmlWriteTemporarioAutorizado` exige o alias WRITE que o bind acabou de aplicar. O trap `bindWrite` continua recusando device que já está em WRITE; o wrapper traduz esse caso para `cml_write_persistente_proibido`.
