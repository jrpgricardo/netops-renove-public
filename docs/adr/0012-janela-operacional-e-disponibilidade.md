# ADR-0012 — Janela operacional 8x5 e cálculo da disponibilidade

**Status**: Aceita · **Data**: 2026-08-27 · **Escopo**: Incremento 1A.2
**Origem**: decisão D3 do `research.md` do 1A.2, mais as questões Q1 e Q2, aprovadas pelo responsável
pelo produto em 2026-08-27

## Contexto

O ADR-0008 fixou que a trilha de auditoria sustenta **99,9%** contra os 99% do plano de controle, e que
a folga de 0,9 ponto é o orçamento de erro dos demais componentes. FR-041 e SC-012 dizem que a medição
é "na janela operacional acordada".

Essa janela **nunca foi acordada**. A spec do 1A.1 registrava que ela entraria com o 1A.2 — era
pendência, não dado herdado. Sem ela, "99,9%" é um número sem denominador.

Três decisões correlatas entram aqui porque todas dependem de tempo: a janela em si, a tolerância de
relógio entre serviços (Q1) e o comportamento da sondagem em falha transitória (Q2).

## Opções consideradas — janela

1. **24x7 desde o piloto.**
2. **Sem janela**, medindo todo o tempo decorrido.
3. **Janela por organização**, conforme o contrato de cada cliente.
4. **8x5 fixa para o piloto**, com modelo que permita evoluir.

## Decisão — janela 8x5

Adotar a opção 4: **segunda a sexta, 08:00–18:00, no fuso horário configurado do cliente, excluindo
janelas de manutenção aprovadas.** As metas de FR-038 e FR-041 — 99% do plano de controle e 99,9% da
trilha — são calculadas **somente** dentro dessa janela.

8x5 corresponde ao uso real do piloto: o 1A.1 e o 1A.2 entregam **administração**, não operação de NOC
contínua. A primeira demonstração de valor operacional é do 1B. Prometer 99,9% em 24x7 para um sistema
que ninguém usa de madrugada seria meta que não descreve nada, e que exigiria plantão para sustentar
um número sem consequência.

### O ponto que precisa estar escrito

**99,9% em 8x5 são cerca de 13 minutos por trimestre. Em 24x7, seriam cerca de 2 minutos.** O mesmo
número, uma exigência seis vezes menor. Quem migrar a janela para 24x7 depois não está apenas mudando
um parâmetro: está tornando a meta seis vezes mais estrita. Isso não pode ser descoberto na primeira
violação.

### O que conta como indisponibilidade

**Incapacidade de persistir na trilha** — o que a sondagem de FR-042 detecta escrevendo em transação
revertida. Especificamente:

| Conta | Não conta |
|---|---|
| Sondagem confirma falha de escrita | Latência alta com escrita bem-sucedida |
| Privilégio de gravar revogado | Falha de uma requisição isolada por conflito de transação |
| Disco cheio, réplica somente-leitura | Reinício planejado dentro de manutenção aprovada |
| Banco inalcançável | Indisponibilidade fora da janela |

Latência não conta porque tem meta própria (p95 ≤ 500 ms, FR-038). Misturar as duas faria uma
plataforma lenta e íntegra parecer indisponível.

### Manutenção aprovada

Declarada **antes**, com início, fim e responsável. Excluída retroativamente, vira desculpa — e uma
métrica que se ajusta depois do fato não mede nada.

### Fora da janela

Indisponibilidade fora da janela **não conta para a meta, mas aparece no histórico**. O operador
precisa saber que aconteceu: uma trilha que cai toda madrugada e volta às 8h atinge 100% na janela e
está claramente quebrada.

### Evolução para 24x7

A janela é **parâmetro, não constante embutida**. O modelo guarda dias da semana, hora de início, hora
de fim e fuso; 24x7 é o caso em que os sete dias vão de 00:00 a 24:00. Mudar não pode exigir reescrever
a medição — e a nota sobre os 13 minutos versus 2 minutos precisa acompanhar a mudança.

### Fuso horário — decisão Q4

`organization.timezone`, **obrigatório**, em formato IANA, com `America/Sao_Paulo` como padrão inicial
configurável. IANA resolve horário de verão sozinho; um deslocamento fixo não resolveria.

- Alteração exige `org.update` e é **auditada**.
- **Vale prospectivamente**: métricas históricas não são recalculadas com o novo fuso. Recalcular
  reinterpretaria janelas já medidas, e um período que estava dentro da meta poderia sair dela por uma
  mudança de sede.
- Validado contra `pg_timezone_names`, **por trigger `BEFORE INSERT/UPDATE`** — decidido em 2026-08-28,
  ao planejar T110. A redação original não dizia *como*, e as duas formas mais óbvias não servem:
  `CHECK` não aceita subconsulta, e `pg_timezone_names` é uma view não imutável; embrulhar a consulta
  numa função declarada `IMMUTABLE` **mentiria ao planejador** — a lista de fusos muda com a base de
  dados de fusos do sistema, e um índice ou uma restauração construídos sobre essa mentira ficariam
  inconsistentes em silêncio.

  O trigger valida no **banco**, que é onde a invariante precisa viver (a coluna não pode aceitar lixo
  por SQL direto), e recusa com **código de erro próprio** — `SQLSTATE 22023`, mensagem
  `fuso_horario_invalido` —, nunca como erro interno. Deixar a validação só na aplicação foi rejeitado
  pela mesma razão que sustenta a RLS: invariante que depende de disciplina de quem escreve a consulta
  não é invariante.

## Decisão — tolerância de relógio (Q1)

**±60 segundos**, com **NTP sincronizado como pré-requisito obrigatório de instalação**.

Com mTLS, deriva de relógio vira falha de certificado: um certificado recém-emitido pode ser rejeitado
como "ainda não válido" se o relógio do worker adiantar. O operador investigaria a PKI enquanto o
problema é NTP.

Por isso a **superfície de saúde detecta e reporta deriva acima do limite como estado específico de
tempo/NTP**, distinto de falha de certificado. As duas causas exigem ações diferentes, e apresentá-las
igual manda o operador para o lugar errado.

Alternativas rejeitadas: ±300 s toleraria ambiente sem NTP, ao custo de aceitar certificado até cinco
minutos após expirar. Sem tolerância, o padrão varia entre o TLS do Python e o do Node — os dois lados
discordariam sobre o mesmo certificado.

## Decisão — sondagem em falha transitória (Q2)

**Confirmação imediata**, com uma separação que é o coração da decisão:

- **Bloquear é imediato.** Na primeira falha da sondagem, operações críticas param. SR-006 não admite
  janela em que uma operação crítica tenha sucesso sem registro possível.
- **Alertar é confirmado.** A sondagem repete em aproximadamente 2 segundos; se a segunda falha
  confirmar, o alerta sai.

Isso satisfaz FR-043: o alerta ocorre na **primeira ocorrência confirmada**, em segundos, sem esperar o
próximo ciclo de 30 segundos. E filtra o soluço — um `deadlock` momentâneo ou uma reconexão de pool não
viram incidente.

A tensão que a decisão resolve é real: "primeira ocorrência" e "não alarmar por transitório" puxam em
direções opostas. Separar bloqueio de alerta atende os dois — a plataforma para na hora, o operador é
acordado só quando é de verdade.

Alternativas rejeitadas: alertar sem confirmação produziria falso positivo a cada reconexão de pool, e
alerta que cria ruído é alerta que se aprende a ignorar. Esperar duas falhas consecutivas de 30 s
levaria até um minuto — contraria FR-043.

## Trade-offs e impacto

**Segurança**: neutro quanto à janela. A tolerância de ±60 s aceita certificado até um minuto após
expirar — janela pequena, e o alerta de 30 e 7 dias (FR-034) existe para que ninguém chegue perto dela.

**Desempenho**: a confirmação de 2 s acrescenta uma escrita de sondagem por falha detectada. Custo
desprezível, e só ocorre quando já há problema.

**Escalabilidade**: nenhum impacto.

**Operação**: NTP vira pré-requisito de instalação — mais um item na lista, e um que numa rede sem
internet exige servidor NTP interno. Em troca, a causa mais confusa de falha de mTLS passa a ter estado
próprio no painel.

## Consequências

- `organization` ganha `timezone`, obrigatório, IANA, padrão `America/Sao_Paulo`. Migração com valor
  padrão para as organizações existentes.
- A janela é configuração da instalação, com dias, horas e fuso — não constante no código.
- A superfície de saúde ganha estado de **tempo/NTP**, distinto de certificado e de indisponibilidade.
- O runbook de FR-043 precisa cobrir os três estados separadamente, porque as ações diferem: sincronizar
  relógio, renovar certificado, restaurar capacidade de gravar.
- Métricas de disponibilidade guardam a janela vigente no momento da medição, para que uma mudança
  futura de janela ou de fuso não reinterprete o passado.
