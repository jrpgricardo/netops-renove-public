# Classificação e relevância do diff mascarado

**Branch**: `feature/napalm-get-facts`  
**Base**: leitura Oxidized 0051 (já publicada)  
**Status**: fatia local. Sem escrita no Oxidized e sem equipamento.

## Critério do MVP

O PRD §3 pede classificar alterações (interface, roteamento, ACL/firewall, VPN, identidade, sistema ou desconhecida) e marcar mudanças sensíveis (rota default, política de acesso, VLAN, BGP, credenciais, NTP) para revisão humana. Aplica-se às linhas **já mascaradas** do diff; não reabre a coleta bruta.

## Contrato

- Entrada: listas `added` e `removed` já públicas (mascaradas).
- Saída: por linha, `categoria` e `sensivel`; resumo das categorias presentes e se há marcação sensível.
- Regras iniciais por padrão de texto (Cisco/IOS comum). Linha sem padrão → `desconhecida`.
- Não persiste classificação (sem migration). Não grava configuração.
- `device.raw_output.read` continua na leitura; a classificação é derivada na resposta/UI.

## Não escopo

Escrita no Oxidized, alteração em dispositivo, lab, novos fabricantes além de heurísticas de texto, persistência do diff.
