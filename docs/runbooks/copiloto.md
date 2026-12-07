# Runbook — Copiloto de consulta e diagnóstico (Incremento 4)

**Quando usar:** operação do assistente em `/copiloto` e no drawer. O Copiloto é
**somente consulta** (ADR-0023): não valida equipamento, não sincroniza Nautobot,
não altera firewall, switch ou roteador.

**Provedor LLM:** sem `NETOPS_LLM_API_KEY` / `COPILOT_LLM_API_KEY` → `MockLlmGateway`
(CI e local). Com chave no ambiente → `OpenAiCompatibleGateway` (base URL/modelo
configuráveis). A chave nunca vai ao repositório nem aos logs.

## Sintomas e primeiras verificações

| Sintoma na UI | O que significa | Primeira verificação |
|---|---|---|
| `[SEM PERMISSÃO PARA COPILOTO]` | Sem `copilot.query` | Membership e matriz RBAC Inc 4 |
| `[INDISPONÍVEL]` · domínio | Sem ação de domínio (ex.: `connector.read`) ou sem registro | Papel do usuário; existência no escopo |
| `[INDISPONÍVEL]` · stale / `[DADOS DESATUALIZADOS]` | Dado >24 h (cautela) ou >7 dias (sem conclusão operacional) | Última validação/sync; disparar validação **fora** do Copiloto |
| `[COPILOTO INDISPONÍVEL]` | Gateway/orquestração falhou | Logs web; mock ativo; sem URL de provedor real |
| Resposta vazia sem rótulo | Defeito — nunca esperado (SC-001) | Abrir incidente; conferir envelope ADR-0026 |

## Dados stale (FR-014–FR-016)

- **≤ 24 h:** fatos e inferências normais.
- **> 24 h e ≤ 7 dias:** fatos citáveis; inferência no máximo confiança `media`; UI mostra desatualizado.
- **> 7 dias:** fato pode aparecer como histórico; domínio entra em `unavailable[stale_data]` e **não** alimenta síntese operacional no mock.

Não “aceite” dado stale pelo Copiloto. Atualize a fonte (validação/sync) pelas rotas de inventário.

## Retenção (90 dias)

Conversas e mensagens do Copiloto têm TTL **90 dias** no MVP. Purge automatizado
(`db/maintenance/purge_copilot_conversations.sql`) gera evento auditado
`copilot.retention.purge`. Configuração por organização é backlog (B-022).

Operador: listagens de conversa mostram só o que ainda não expirou no escopo ativo.

## Auditoria (falha fechada)

- Toda consulta autorizada grava `copilot.query` **antes** da síntese (SR-011).
- Negativa de autorização grava `authz.denied` e sobrevive à resposta.
- Campos allowlisted; segredo/caminho de cofre/sessão **não** entram na trilha nem no LLM.

## Limites de somente consulta

O Copiloto **não**:

- executa playbooks AWX, altera ACL/firewall, escreve em equipamento;
- lê valor de segredo do cofre;
- envia `validation_raw` ao LLM sem `device.raw_output.read`;
- substitui o seletor de organização/ambiente — o escopo é o da sessão.

Recomendações na UI são checklist **desabilitado** (`executable: false`).

## Isolamento

Escopo = par organização + ambiente (RLS + views `copilot_v_*` com
`security_invoker`). Organização A nunca vê B. Sem escopo fixado, leituras
tenant devolvem vazio.

## Encerramento

Se a consulta for útil mas a rede continuar degradada, abra o runbook do
componente (dispositivo, conector, trilha) — o Copiloto aponta evidências, não
fecha o incidente sozinho.
