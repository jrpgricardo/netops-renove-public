# Evento operacional e correlação local

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem lab, sem ITSM live.

## Critério

PRD §7 — registro unificado de evento operacional e correlação por dispositivo/tempo com o incidente. Também sinaliza frescor das últimas coletas na ficha.

## Contrato

- `ops_event` com RLS; kinds: `manual`, `falha_coleta`, `analise`, `mudanca`.
- `incident.read` lista/correla; `incident.update` cria evento e vincula.
- Correlação: mesmo `device_id`, janela ±2h do `updated_at` do incidente (ou `created_at`).
- Frescor: última coleta NAPALM e vínculo Oxidized na ficha — sem inventar “backup ok”.
- Sem Batfish, sem reachability live.
