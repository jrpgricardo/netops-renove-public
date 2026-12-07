# 0063 — Motor Batfish lab (grafo declarado)

**PRD:** §6 validação pré-mudança · aceitação “cenário acordado com limitações”.  
**Ambiente:** lab. Sem imagem Batfish completa (disco / parsing real fora desta fatia).

## Decisão

Enquanto não houver serviço Batfish + configs, o ambiente lab pode ativar
`NETOPS_BATFISH_MOTOR=lab_fixture`: motor que avalia **reachability/rota** sobre um
**grafo declarado** (fixture versionada). Não é parsing de IOS/FortiOS.

- Motor desligado / ausente → `motor_ausente` (0061, inalterado).
- Motor lab → `sucesso` | `falha` | `limitacao` com texto explícito de cobertura.
- Gate `block_on_critical` passa a poder `bloqueado` / `liberado` com vereditos reais do lab.

## Contrato

- `case_params` opcionais na validação (`src`, `dst`, `interface` — texto curto, sem segredo).
- Coluna `case_params` jsonb em `batfish_validation` (migração `0073`).
- Sem armazenar configuração bruta de dispositivo.
- Fora: pybatfish, container Batfish, gate obrigatório no AWX, NAPALM live HW.
