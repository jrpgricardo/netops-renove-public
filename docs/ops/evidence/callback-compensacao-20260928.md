# Callback de compensação — 2026-09-28

Partida `4178e1f`. Sem I/O live, sem banco persistente, sem leitura de segredo.

## Lacuna

O controlador de lab (`deploy/compose/awx-lab/tower_api.py`) traduz rc 0 em
`sucesso`. Uma execução de compensação (`compensates_execution_id` preenchido,
`extra_vars.rollback`) recebendo esse status fazia `aplicarCallbackAwx`
gravar o plano como `executado` e não sincronizar a ida. O modelo do Corte B
não tem volta de `pos_checagem_falhou` para `executado` por esse caminho.

O launch que falha depois do INSERT deixava a linha em `em_execucao` sem job.
O timeout posterior podia marcar `falhou` um plano que outra execução já tinha
colocado em curso. Cancelar `rollback_em_execucao` ou `rollback_pendente`
mexia no plano e deixava o par aberto.

`device.lab_write_binding` omitia `correlation_id` em `params`, embora a
allowlist da ação declare o campo. A coluna da trilha já recebia o id.

## Correção

- Compensação com `sucesso`/`sucesso_parcial` vira `rollback_concluido`;
  `falhou`/`pos_checagem_falhou` vira `rollback_falhou`. O plano não muda.
  A auditoria usa `automation.rollback.completed`.
- O controlador, com `rollback: true`, emite `rollback_concluido` ou
  `rollback_falhou`.
- Falha depois do INSERT fecha a execução em `falhou` ou `rollback_falhou`.
  O plano não avança.
- Cancelamento recusa rollback em curso.
- A ida renovada para `rollback_pendente` ganha mais 30 minutos de timeout.
- Os dois eventos `device.lab_write_binding` (CML e Forti) incluem
  `correlation_id` nos params mascarados.

## Fora desta correção

`f2_fortios_sessao_expirada` continua sem rota. O job SQL de timeout histórico
não foi reescrito. Schemas `AwxHealth` e `PlaybookAlignment` já têm teste de
caminho; o corpo não ganhou asserção nova porque a rota não divergiu.

## Gates locais

Typecheck, lint, unit 1182, contract 340. Pytest do status do controlador: 2 passed.
Contract, trace, hash e worker gates desta campanha permanecem os da rodada
do GET (sem mudança de contrato, playbook ou worker).

Coverage em `.80` no tip `1edaa15`: 248 arquivos passaram, 2 ignorados;
2492 testes passaram, 33 ignorados; statements 82,07%; `lib/automacao` 92,26%.
Sem falha de piso. Log `/tmp/netops-coverage-callback-20260928.log`.

E2E não rodou: não há componente de browser novo.
