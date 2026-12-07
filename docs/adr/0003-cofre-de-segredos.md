# ADR-0003 — Cofre dedicado (OpenBao) para segredos de equipamento

**Status**: Aceita · **Data**: 2026-08-25 · **Escopo**: incremento 001

## Contexto

O Princípio I proíbe a aplicação persistir valor de credencial, e FR-015 exige que o segredo seja
armazenado apenas como referência. SR-007 exige escrita única: o segredo é informado uma vez e nunca
mais é legível.

## Opções consideradas

1. Cofre dedicado OpenBao, compatível com a API do HashiCorp Vault.
2. Recurso de cofre embutido no próprio PostgreSQL.
3. Integração com o cofre já operado pelo cliente.

## Decisão

Adotar a opção 1. A aplicação persiste `vault_path` e `vault_version`; somente o serviço de rede
resolve o valor, em memória, no momento da conexão. O caminho segue
`netops/{org_slug}/{environment_slug}/credentials/{credential_id}` e a política do serviço é escopada
por prefixo de organização **e ambiente** (revisão de 2026-08-25, CHK001), de modo que um token de job
não alcança segredos de outro ambiente nem de outra organização.

A resolução é feita na **versão exata** pedida pela requisição. Quando a versão não existe mais, o
serviço recusa com veredito próprio em vez de cair para a versão corrente em silêncio — cair seria
mascarar uma rotação e produzir um veredito atribuído à versão errada (CHK013, FR-046).

## Trade-offs e impacto

**Segurança**: positivo e determinante — separação real de custódia. Comprometer o banco da aplicação
não entrega nenhum segredo. Política por caminho mapeia diretamente para escopo por organização, e o
cofre mantém trilha própria, independente da aplicação.

**Desempenho**: leve custo por validação, uma resolução de segredo por conexão. Irrelevante na escala
de 300 dispositivos e sob validação disparada por humano.

**Escalabilidade**: neutro. O cofre não está no caminho de leitura da interface, apenas no de
validação.

**Operação**: negativo — um quarto componente para instalar, selar, desselar e fazer backup. O
procedimento de recuperação precisa cobrir o cofre separadamente do banco, sob risco de credenciais
irrecuperáveis.

## Consequências

- A rotação é operação do cofre, refletida em `vault_version`; a aplicação nunca vê o valor antigo nem
  o novo. Como o veredito de conectividade é atribuído a uma versão específica, a rotação invalida
  automaticamente os vereditos anteriores e devolve os dispositivos a "validação necessária" (FR-046).
- Migrar para a opção 3 no futuro é troca de implementação atrás da mesma referência, sem alterar o
  modelo de dados.
- A opção 2 foi rejeitada por deixar o segredo no mesmo banco da aplicação, enfraquecendo exatamente
  a separação que o Princípio I busca.
