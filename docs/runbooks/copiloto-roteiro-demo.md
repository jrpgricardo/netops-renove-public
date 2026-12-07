# Roteiro de demonstração — Copiloto NetOps (pt-BR)

Dados **fictícios** de laboratório. Sem equipamento real, sem provedor LLM real,
sem segredos de produção. Use seed de demo ou o quickstart do Incremento 4.

**Duração sugerida:** 10–12 minutos.

## Preparo (2 min)

1. Ambiente lab com org `Demo Copiloto` / env `lab`.
2. Usuários: engenheiro (consulta ampla) e leitor (só `device.read` + `copilot.query`).
3. Fixtures: `rtr-demo-01` validado há <24 h; `rtr-demo-stale` com validação >7 dias;
   um alerta crítico aberto; conector Nautobot lab (opcional).
4. Confirme `createLlmGateway().name === "mock"`.

## Roteiro

| # | Ação | O que o público deve ver |
|---|---|---|
| 1 | Login engenheiro → `/copiloto` | Cabeçalho com organização · ambiente; `[COPILOTO PRONTO]` |
| 2 | Perguntar: *“Qual o status do dispositivo rtr-demo-01?”* | `[FATO]`, `[INFERÊNCIA]`, fontes/`correlation_id`; sem botão Executar |
| 3 | Perguntar: *“Quais alertas críticos estão abertos?”* | Lista do ambiente ativo; evidências rotuladas |
| 4 | Perguntar: *“Status do rtr-demo-stale”* | `[INDISPONÍVEL]` / `[DADOS DESATUALIZADOS]`; explicar limiares 24 h / 7 dias |
| 5 | Logout → login **leitor** → *“Como está o conector Nautobot?”* | Domínio em indisponível (`permission_denied`); dispositivo ainda consultável |
| 6 | Mostrar que recomendações não disparam sync/validação | Checklist desabilitado; Princípio V |
| 7 | (Opcional) Mencionar retenção 90 dias e auditoria `copilot.query` | Sem abrir trilha com segredos |

## Encerramento (1 min)

- Copiloto = diagnóstico com evidência, não automação de rede.
- Próximo marco (planejado): Automação Governada — humano no circuito; AWX/Oxidized
  **antes** de qualquer escrita em firewall/switch/roteador.

## Não demonstrar

- Piloto SC-004 em hardware real.
- Credencial real, DPA ou chamada a LLM externo.
- Mutação de allowlist/firewall “para o demo ficar bonito”.
