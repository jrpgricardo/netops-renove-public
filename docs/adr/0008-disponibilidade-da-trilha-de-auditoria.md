# ADR-0008 — Segurança antes de disponibilidade: meta da trilha de auditoria

**Status**: Aceita · **Data**: 2026-08-26 · **Escopo**: Incremento 1A
**Origem**: item CHK052 do gate de qualidade

## Contexto

O ADR-0007 estabeleceu que operações críticas **falham fechadas** quando a trilha de auditoria não pode
persistir: nenhuma operação crítica prossegue sem registro. A consequência foi registrada lá, mas sem
número: a trilha passou a ser o **teto** da disponibilidade do plano de controle. Se ela cai,
autenticação e operações de credencial caem junto — por desenho, não por acidente.

Isso criou uma contradição silenciosa com SC-008, que promete 99% de disponibilidade do plano de
controle no piloto. Uma trilha a 99% tornaria essa meta inalcançável, porque qualquer outra falha se
somaria a ela. Nada no desenho dizia qual disponibilidade a trilha precisava ter para que a promessa se
sustentasse.

## Opções consideradas

1. Degradar em vez de falhar fechado: permitir a operação e registrar depois, aceitando janela sem
   rastro.
2. Falhar fechado apenas para escrita, deixando autenticação e leitura passarem sem registro.
3. Falhar fechado para todas as operações críticas, com meta de disponibilidade da trilha superior à
   do plano de controle.

## Decisão

Adotar a opção 3 — **segurança primeiro**, conforme decisão do responsável pelo produto em 2026-08-26.

**Meta**: a trilha de auditoria sustenta **99,9% na janela operacional acordada**, contra 99% do plano
de controle. A folga de 0,9 ponto percentual é o orçamento de erro dos demais componentes. A relação
não é estética: com falha fechada, `disponibilidade(plano de controle) ≤ disponibilidade(trilha)`, e
uma meta igual não deixaria margem para nenhuma outra falha existir.

Três consequências operacionais foram tornadas requisito, e não recomendação:

- **Verificação dedicada** (FR-042) que confirma a capacidade de **persistir**, não apenas a
  conectividade. Uma sondagem de escrita em transação revertida detecta disco cheio, permissão
  revogada e réplica somente-leitura — falhas que respondem a um `ping` de conexão e ainda assim param
  a plataforma inteira.
- **Alerta na primeira ocorrência** (FR-043), sem esperar falhas consecutivas. A regra de três falhas
  faz sentido para um conector, cuja oscilação é ruído; não faz para o componente que bloqueia
  operação crítica no instante em que cai.
- **Runbook operacional** que documenta diagnóstico, contenção e restabelecimento — e, explicitamente,
  o que **não** fazer. Desligar a falha fechada para restaurar disponibilidade é a saída que um
  operador sob pressão vai considerar, e é exatamente o que esta decisão recusa: produziria operação
  crítica sem registro, que é o dano que a falha fechada existe para evitar.

## Trade-offs e impacto

**Segurança**: é o ponto da decisão. Nenhuma janela de operação crítica sem rastro, em nenhuma
circunstância — inclusive durante incidente, que é justamente quando o rastro mais importa e quando a
tentação de desligá-lo é maior.

**Desempenho**: a sondagem periódica de escrita tem custo desprezível. O caminho crítico ganha uma
verificação de estado da trilha, resolvida em memória.

**Escalabilidade**: neutro.

**Operação**: negativo e o preço real desta decisão. A trilha vira componente de missão crítica, com
exigência de disponibilidade maior que a do produto que ela audita — o que na prática significa
tratamento de banco de dados de produção: backup verificado, monitoração de espaço e de permissão,
e procedimento de restabelecimento ensaiado. Numa instalação no ambiente do cliente, isso recai sobre
a operação do cliente, e precisa estar no contrato do piloto.

A opção 1 foi rejeitada porque uma janela sem rastro é indistinguível, depois, de uma janela em que
algo foi feito e apagado. A opção 2 foi rejeitada porque autenticação é precisamente o evento que uma
auditoria de acesso precisa ter: deixá-la passar sem registro esvazia a trilha no ponto mais sensível.

## Consequências

- FR-041, FR-042 e FR-043 no 1A; SC-012 mede a meta e o alerta.
- Runbook em `deploy/compose/maintenance/RUNBOOK-auditoria.md`, referenciado pelo alerta.
- A saúde da trilha entra no painel de componentes desde o 1A (FR-039).
- SC-008 e FR-041 precisam ser revisados juntos: mexer em um sem o outro quebra a relação de teto.
