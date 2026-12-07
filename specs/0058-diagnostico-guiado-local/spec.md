# Diagnóstico guiado com dados locais

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem lab e sem reachability live.

## Critério

PRD §4 — verificações predefinidas. Nesta fatia, só o que já está no banco do NetOps:

- falha na última coleta NAPALM (fatos/interfaces/rotas/vizinhos);
- interface marcada down na última coleta `get_interfaces`;
- ausência de vínculo Oxidized (não afirma ausência de backup);
- coleta NAPALM nunca registrada.

Fora: perda de reachability live, Batfish, escrita.

## Contrato

- `GET /api/devices/{id}/diagnostico` com `device.read`.
- Lista de achados `{ codigo, severidade, resumo, fonte, occurredAt? }`.
- Isolamento RLS. Sem segredo na resposta.
