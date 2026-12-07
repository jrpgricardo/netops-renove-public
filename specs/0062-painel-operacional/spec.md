# 0062 — Painel operacional inicial

**PRD:** §7 Centro operacional · critério de aceite (painel / cobertura).  
**Escopo:** lab / dados locais. Sem conectores live novos, sem lab hardware.

## Objetivo

Após autenticação com escopo único, o operador vê um **painel inicial** com:

1. Cobertura de inventário local (dispositivos, Oxidized, NAPALM)
2. Falhas de coleta NAPALM recentes (contagem)
3. Incidentes abertos (contagem + atalho)
4. Jobs / planos de automação em estados operacionais (contagem)
5. Validações Batfish recentes com outcome não-sucesso (contagem)
6. Atalhos para saúde de conectores e áreas relacionadas

## Fora

- Motor Batfish live, ITSM, recomendações de IA, B-039 design system
- Mudança de política de retenção NAPALM

## Critérios

- RLS / escopo ativo em todas as contagens
- Seções omitidas quando a permissão correspondente negar (fail-closed na UI)
- Pós-login (escopo único) destino = `/painel`
- Testes unitários das contagens; typecheck/lint da fatia
