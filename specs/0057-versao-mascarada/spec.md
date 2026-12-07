# Visualização de uma versão mascarada (Oxidized)

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem lab e sem escrita no Oxidized.

## Critério

PRD §3 — exibir configuração de uma versão com segredos conhecidos mascarados. Reutiliza o blob `version/view` já usado no diff. Resposta pública: até 500 linhas mascaradas em `lines`. Marcadores de omissão não entram na lista.

## Contrato

- `oid_view` exclusivo (sem `oid_a`/`oid_b`).
- `device.raw_output.read`.
- Sem persistir configuração. Sem migration.
