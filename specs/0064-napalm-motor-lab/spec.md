# 0064 — Motor NAPALM lab (SSH real + fixture)

**PRD:** §4 coleta sob demanda.  
**Ambiente:** lab / simulador SSH. Sem equipamento HW nem parsing IOS completo.

## Decisão

`NETOPS_NAPALM_MOTOR=lab_fixture` no worker:

1. Mantém pin de host identity e autenticação SSH **real** contra o alvo (simulador).
2. Não abre o driver NAPALM `ios` (o sim não fala CLI IOS).
3. Devolve fatos/interfaces/rotas/vizinhos de **fixture lab** documentada.
4. Sem motor → comportamento 0052 (NAPALM real / falha honesta).

## Contrato

- Limitações explícitas no erro sanitizado? Não — outcome `sucesso` com `driver=lab_fixture`.
- Auditoria já grava `driver`; UI mostra o driver.
- Fora: retenção de saída bruta, HW RB5009/CML, novos vendors, escrita.

## Aceite

- Testes worker: auth OK no sim → fatos fixture; auth falha → `autenticacao_recusada`.
- Compose worker: `NETOPS_NAPALM_MOTOR` default `lab_fixture` nesta lab `.82`.
