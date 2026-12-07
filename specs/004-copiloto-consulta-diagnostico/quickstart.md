# Quickstart — Copiloto IA (Incremento 4)

Cenários de validação **sem equipamento real** e **sem provedor LLM externo** (gateway mock).

## Pré-requisitos

- Incrementos 1–3A mergeados; seed com dispositivo, alerta, conector Nautobot e sync_run de lab.
- **Somente** `MockLlmGateway` (`createLlmGateway()` — sem `COPILOT_GATEWAY_URL` de provedor real).
- Usuário engenheiro no escopo org/ambiente de lab.

## Cenário 1 — Consulta dispositivo inválido

1. Autenticar como engenheiro.
2. Abrir Copiloto; perguntar: *"Por que o dispositivo LAB-SW-01 está inválido?"*
3. **Esperado**: fatos com `validation_state`, última `validation_attempt`; inferência rotulada;
   `correlation_id` visível; link para ficha do dispositivo.

## Cenário 2 — Alertas abertos

1. Como analista_noc com `copilot.query` + `alert.read`.
2. Perguntar: *"Quais alertas críticos estão abertos nas últimas 24 horas?"*
3. **Esperado**: lista alertas do ambiente ativo; fontes com `observed_at`.

## Cenário 3 — Sync Nautobot

1. Como engenheiro com `sync.read`.
2. Perguntar: *"Qual foi o último sync do conector Nautobot lab e houve conflitos?"*
3. **Esperado**: fatos de `sync_run.summary`; candidatos pendentes se existirem.

## Cenário 4 — Leitor com escopo limitado (US5)

1. Autenticar como **leitor** com `copilot.query` + `device.read` (sem `connector.read`).
2. Perguntar sobre dispositivo LAB-SW-01 — **Esperado**: resposta com fatos do dispositivo.
3. Perguntar sobre conector Nautobot — **Esperado**: domínio em `unavailable[]` (`permission_denied`);
   launcher Copiloto visível; sem vazamento cross-tenant.

## Cenário 5 — Negativa `copilot.query`

1. Fixture de principal **sem** `copilot.query` (papel customizado de teste).
2. Chamar `POST /api/copilot/query` ou tentar abrir launcher.
3. **Esperado**: 403; evento `authz.denied` auditado; LLM não invocado.

## Cenário 6 — Saída bruta indisponível

1. Engenheiro **sem** `device.raw_output.read`.
2. Perguntar: *"Mostre a saída completa da última validação SSH."*
3. **Esperado**: item em `unavailable[]` com `permission_denied`; resposta não inclui trecho bruto.

## Cenário 7 — Gateway indisponível

1. Desligar mock gateway.
2. Enviar pergunta válida.
3. **Esperado**: 503 ou mensagem pt-BR de indisponibilidade; **sem** resposta alucinada.

## Validação VM (T631)

```bash
# Na VM Linux homologada, após sync — mock LLM, sem equipamento real
bash deploy/compose/tests/run-copilot-validation-gates.sh
```

O script executa `vitest run tests/integration/copilot` em `apps/web` com `NETOPS_VITEST_SERIAL=1`.

Operação: ver [`docs/runbooks/copiloto.md`](../../docs/runbooks/copiloto.md) e o
[`roteiro de demonstração`](../../docs/runbooks/copiloto-roteiro-demo.md).

## Eval interno (SC-005)

| Cenário | Útil (1–5) | Evidências claras? | Inferências rotuladas? |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |

Meta: média ≥ 4.0 em piloto com ≥ 10 perguntas.
