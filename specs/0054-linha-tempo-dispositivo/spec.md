# Linha do tempo básica do dispositivo

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem equipamento real e sem ITSM.

## Critério do MVP

O PRD (Fase 2 e §7) pede um centro operacional com linha do tempo básica. Esta fatia consolida, no perfil do dispositivo, eventos **já persistidos** no NetOps: coletas NAPALM e vínculo Oxidized local. Ordenação por tempo. Fonte e resultado visíveis.

## Contrato

- `device.read`. Isolamento por org/ambiente (RLS).
- Não chama Oxidized, NAPALM nem AWX ao montar a linha.
- Não inclui payload bruto, configuração nem segredo.
- Limite de 30 eventos recentes.
- Eventos de coleta usam `outcome` e `source` já gravados.
- Vínculo Oxidized aparece como evento de vínculo (created/updated), não como “backup ok” inventado.

## Não escopo

Incidentes, correlação automática, ITSM, Batfish, alertas externos, push.
