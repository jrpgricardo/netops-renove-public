# Centro de incidentes operacional (mínimo)

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem ITSM live e sem lab.

## Critério

PRD §7 — abrir, atribuir, comentar, severidade, encerrar com causa e ação; preparar vínculo de ticket (`ticket_ref`) sem conector.

## Contrato

- Ações: `incident.read|create|update|close` na matriz publicada.
- Tabelas `ops_incident` e `ops_incident_note` com RLS FORCE.
- Evidências só metadados em jsonb; sem segredo.
- Sem push de ticket para ITSM nesta fatia.
