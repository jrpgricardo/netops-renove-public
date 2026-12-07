# Runbook — reconciliação de inventário com Nautobot

**Quando este runbook dispara:** operador precisa alinhar o inventário local com o Nautobot
canônico do cliente (Incremento 3A), ou há candidatos pendentes, conflitos após sync, ou
dispositivos importados aguardando validação.

## Pré-requisitos

1. Conector Nautobot **ativo** e com verificação `disponivel` em `/conectores`.
2. Credencial do conector válida e com permissão de leitura em `/api/dcim/devices/`.
3. Endereços do inventário Nautobot na allowlist de destinos autorizados.
4. Papel com `connector.sync` para disparar sync e `reconciliation.candidate.resolve` para
   confirmar candidatos.

## Fluxo operacional

### 1. Sincronizar inventário

1. Acesse **Dispositivos** → seção **Reconciliação com Nautobot**.
2. Selecione o conector Nautobot do ambiente.
3. Clique em **Sincronizar inventário** (`POST /api/connectors/{id}/sync`).

A sincronização é **somente leitura** no Nautobot. O worker busca páginas via mTLS; nenhum
segredo atravessa a interface web.

### 2. Interpretar o resumo

| Contador | Significado |
|---|---|
| Importados | Dispositivos novos criados a partir do Nautobot |
| Vinculados | Registros locais associados por ID Nautobot ou correspondência exata |
| Conflitos | Divergência entre valor local e canônico — exige decisão manual |
| Candidatos | Correspondência provável (IP + site) — exige confirmação explícita |

O painel exibe o número de **conflitos da última sincronização**.

### 3. Resolver candidatos pendentes

Cada candidato mostra o dispositivo local e o registro Nautobot sugerido.

- **Confirmar** — promove o vínculo; campos estruturais do Nautobot prevalecem.
- **Rejeitar** — descarta a sugestão; o registro local permanece inalterado.

Ambas as ações geram trilha de auditoria (`reconciliation.candidate.resolve`).

### 4. Conflitos

Conflitos aparecem no contador e no estado de inventário **Conflito** do dispositivo.
Revise campo a campo antes de promover ou corrigir manualmente. Não há reconciliação
automática silenciosa.

## Estados de inventário na listagem

| Estado | Rótulo na UI | Ação |
|---|---|---|
| `pending_reconciliation` | Reconciliação pendente | Cadastro manual aguardando sync ou promoção |
| `reconciled` | Reconciliado | Alinhado ao Nautobot |
| `conflict` | Conflito | Investigar divergência |

## O que este fluxo NÃO faz

- Não valida conectividade SSH/API do equipamento — use **Validar conectividade** separadamente.
- Não escreve no Nautobot — importação unidirecional.
- Não expõe valores de credencial na interface.

## Falhas comuns

| Sintoma | Causa provável | Ação |
|---|---|---|
| Sync falha com `conector_nao_nautobot` | Conector errado selecionado | Usar conector `kind=nautobot` |
| `falha_autenticacao` | Token revogado | Rotacionar credencial do conector |
| `tempo_limite` | Nautobot lento | Aumentar `timeout_ms` do conector |
| Nenhum candidato após sync | Sem correspondência IP+site | Cadastrar manualmente ou ajustar site/IP |
| Conflitos persistentes | Dados locais divergentes do canônico | Corrigir local ou promover explicitamente |

## Encerramento

Operação concluída quando:

- Candidatos pendentes zerados (confirmados ou rejeitados).
- Conflitos resolvidos ou aceitos com registro de decisão.
- Dispositivos críticos com `inventoryState=reconciled` e validação de conectividade quando aplicável.
