# Fase 0 — Pesquisa e Decisões

**Feature**: Cadastro Seguro de Dispositivos Multivendor · **Data**: 2026-08-25

Todas as lacunas de contexto técnico foram resolvidas. Não restam marcadores
`NEEDS CLARIFICATION`.

**Revisão 2026-08-25** — R4 e R5 revistas e R13 acrescentada, em resposta aos itens CHK001, CHK026,
CHK045 e CHK046 do gate de qualidade.

**Revisão 2026-08-26** — escopo dividido em dois incrementos (ADR-0005). R8, R9, R10 e R11 saíram
porque dependem de equipamento; seguem no commit `4f772e5` e voltam como insumo do Incremento 2.

**Revisão 2 — 2026-08-26** — realinhamento à Fase 1 do PRD (ADR-0005 rev.2). R7 (avaliação de
destinos) e R14 (armazenamento de identificadores de job) saíram: ambas descreviam mecanismos sem
consumidor neste incremento e migram para o Incremento 2, preservadas no commit `6439ae0`. R13
revisada; R15 e R16 acrescentadas.

**Revisão 3 — 2026-08-26** — Incremento 1 dividido em 1A e 1B (ADR-0005 rev.3). R16 migrou para o 1B.

**Revisão 4 — 2026-08-26** — 1A dividido em 1A.1 e 1A.2 (ADR-0005 rev.4). R13 (fronteira), R15
(ingestão de auditoria) e R17 (sondagem de persistência) migraram para o 1A.2, junto com os requisitos
que as originavam. R18 acrescentada.

---

## R1. Modelo de implantação

**Decisão**: instalação única no ambiente do cliente, via Docker Compose, internamente multitenant.

**Justificativa**: o PRD lista o ambiente de implantação como decisão a fechar antes do
desenvolvimento. A validação de conectividade (FR-011 e FR-012 do Incremento 2) exige alcance direto à rede de
gerenciamento; instalar no cliente resolve isso sem coletor nem túnel, e sustenta a meta de cinco dias
úteis de implantação. A multitenancy permanece obrigatória mesmo em instalação dedicada, porque o
PRD §1 exige separar clientes, ambientes e unidades operacionais, e o Princípio II não abre exceção
por topologia de implantação.

**Alternativas consideradas**: plano de controle SaaS com coletor no cliente — é a arquitetura alvo
para operação MSP, mas exigiria empacotar, distribuir, versionar e atualizar o coletor já no primeiro
incremento; SaaS puro com VPN por cliente — evita o coletor, mas transfere o custo para a operação de
rede e cria dependência de túnel em cada piloto.

**Consequência**: o desenho não pode assumir saída para a internet em tempo de execução. Imagens,
dependências e catálogo de fornecedores precisam estar disponíveis offline.

---

## R2. Divisão de runtimes

**Decisão**: TypeScript sobre Node.js para experiência e API de produto; Python isolado para o
serviço que fala com os equipamentos.

**Justificativa**: Nornir, NAPALM e Netmiko concentram os drivers multivendor, o tratamento de
particularidades por fornecedor e a normalização de fatos. O PRD já desenha "workers isolados para
Nornir/NAPALM". A camada de experiência fica em Next.js, que é onde o time tem domínio e onde a
densidade de informação exigida pelo Princípio VII é mais barata de construir.

**Alternativas consideradas**: Node puro, que exigiria reimplementar drivers por fornecedor —
recriar o que já existe, contra a posição "integrar antes de recriar"; Python full-stack, que unifica
o ecossistema com Nautobot, AWX e Batfish, mas custa a camada de experiência.

**Consequência**: a fronteira entre os dois runtimes vira fronteira de confiança e precisa de
contrato versionado desde a v1 (`contracts/probe-v1.yaml`).

---

## R3. Cofre de segredos

**Decisão**: OpenBao dedicado, compatível com a API do HashiCorp Vault. A aplicação armazena apenas
caminho lógico e versão; somente o *probe* resolve o valor, em memória, no momento da conexão.

**Justificativa**: o Princípio I proíbe a aplicação persistir o valor. Cofre separado dá separação
real de custódia, política por caminho — o que mapeia bem para escopo por organização —, rotação
versionada e trilha própria, independente da aplicação. OpenBao evita dependência de licença
proprietária em instalação no cliente.

**Alternativas consideradas**: cofre embutido no PostgreSQL, que reduz componentes mas deixa o
segredo no mesmo banco da aplicação; integração com o cofre já operado pelo cliente, que é o melhor
alvo de longo prazo mas exigiria um conector diferente por piloto.

**Consequência**: o caminho no cofre segue `netops/{org_id}/credentials/{credential_id}`, e a política
de acesso do *probe* é escopada por prefixo de organização, de modo que um token de job não alcança
segredos de outra.

---

## R4. Isolamento entre organizações

**Decisão**: Row-Level Security no PostgreSQL, com `app.current_org` **e** `app.current_env` fixados
por transação, sobre um papel de aplicação sem `BYPASSRLS`.

**Justificativa**: o Princípio II exige que nenhuma consulta opere sem escopo. Filtro apenas na
aplicação depende de disciplina em cada consulta e falha em silêncio quando alguém esquece um `WHERE`.
Com RLS, o esquecimento resulta em conjunto vazio, não em vazamento. A verificação passa a ser
testável contra um banco real, e não por revisão de código.

**Alternativas consideradas**: um esquema por organização, que dá isolamento forte mas multiplica
migrações e complica consultas administrativas; filtro na aplicação, rejeitado pelo modo de falha.

**Consequência**: toda conexão precisa fixar organização e ambiente antes da primeira consulta, e
nenhuma tabela do domínio pode existir sem as duas colunas. Uma variável fixada e a outra não é modo
de falha pior que nenhuma das duas — a política precisa exigir ambas, de modo que a ausência resulte
em conjunto vazio.

**Revisão 2026-08-25 (CHK001)**: o escopo passou de organização para organização **e ambiente**,
porque o PRD §1 exige separar clientes, ambientes e unidades operacionais e a spec modelava apenas o
primeiro. Unidade operacional é filtro adicional, não fronteira de isolamento: promovê-la a chave de
RLS multiplicaria as políticas sem ganho de contenção, já que o vazamento que importa é entre clientes
e entre produção e laboratório.

---

## R5. Imutabilidade da trilha de auditoria

**Decisão**: tabela somente-adição com `UPDATE` e `DELETE` revogados no papel da aplicação, mais um
trigger que rejeita ambos, e expurgo por retenção executado por um papel administrativo separado.

**Justificativa**: FR-012 e SR-004 exigem que não exista caminho de aplicação que altere ou remova um
registro. Revogar o privilégio é a garantia estrutural; o trigger cobre o caso de alguém conceder o
privilégio por engano numa migração futura. A retenção continua possível (SR-008) sem devolver poder
de edição à aplicação.

**Alternativas consideradas**: encadeamento criptográfico de registros, que detecta adulteração mas
não a impede e adiciona custo de verificação; trilha em serviço externo, descartada por adicionar
componente numa instalação que já terá quatro.

**Revisão 2026-08-25 (CHK026)**: SR-004 exigia imutabilidade e SR-008 exigia descarte por retenção,
sem que nada dissesse como os dois convivem — lida sozinha, a spec se contradizia. A conciliação agora
é explícita em FR-016: o registro é imutável **até** vencer a retenção; o descarte é executado por
processo administrativo fora da aplicação e **grava na própria trilha** um evento com período,
quantidade, política, motivo, executor e data; esse evento não é elegível a descarte. Assim a trilha
nunca perde a evidência do que saiu dela, e retenção deixa de ser um caminho oblíquo para apagar
registro.

---

## R6. Autenticação e sessão

**Decisão**: autenticação própria da plataforma com Argon2id, sessão do lado do servidor referenciada
por cookie `httpOnly`, `Secure` e `SameSite=Lax`, com revogação imediata.

**Justificativa**: FR-005 exige encerrar sessões ativas no instante em que um usuário é desativado, e
SR-011 proíbe que uma sessão valha para mais de uma organização. Token autocontido não permite
revogação imediata sem lista de bloqueio, que reintroduz estado no servidor de qualquer modo. Sessão
no servidor resolve os dois requisitos com um mecanismo só. A organização ativa é atributo da sessão,
não do token.

**Alternativas consideradas**: token autocontido de curta duração com renovação, rejeitado pela
janela entre desativação e expiração; provedor de identidade externo, fora do escopo deste incremento
por decisão registrada nos Limites de Escopo.

---

## R12. Estratégia de testes

**Decisão**: RLS e grants de auditoria exercitados com Testcontainers contra PostgreSQL real;
idempotência exercitada contra Redis real, sob concorrência entre réplicas do worker; a fronteira
testada com certificados propositalmente expirados, inválidos e emitidos por outra autoridade; jornadas
completas em Playwright.

**Justificativa**: a seção de Qualidade da Constitution classifica tenancy, RBAC, auditoria e segredos
como risco crítico, exigindo caso negativo de autorização e de isolamento. Isolamento por RLS e
imutabilidade por grant só são demonstráveis contra o banco real — um dublê de banco provaria apenas
que o dublê funciona.

**Alternativas consideradas**: banco em memória, incapaz de reproduzir RLS e privilégios; dublê de
Redis, incapaz de reproduzir a corrida entre réplicas que é justamente o que se quer provar.

**Revisão 2026-08-26**: alvos de rede simulados saíram deste incremento junto com a funcionalidade que
os exigia. No Incremento 2 eles voltam para contrato e regressão — e, por decisão registrada, **não**
servem para comprovar cobertura por fabricante, que exige laboratório com equipamento real.

---

## R18. Falha fechada sem infraestrutura: a transação compartilhada

**Decisão**: no 1A.1, o registro de auditoria é gravado na **mesma transação** da operação que ele
descreve. Falha ao gravar reverte a operação.

**Justificativa**: a divisão em 1A.1 e 1A.2 empurrou para o segundo a sondagem da trilha, o alerta e a
falha fechada baseada nela. Isso abriria, no 1A.1, uma janela em que uma operação crítica teria sucesso
e o registro dela não existiria — exatamente o dano que a decisão do ADR-0008 recusa.

A transação compartilhada fecha essa janela **sem nenhuma infraestrutura**: é uma propriedade do banco,
não um componente. Ela não substitui a sondagem do 1A.2, que cobre um caso diferente — a incapacidade
de persistir que se manifesta antes de qualquer transação existir, e os eventos originados fora do
processo da aplicação.

**Alternativas consideradas**: gravar a auditoria de forma assíncrona, que é mais rápido e abre
precisamente a janela que se quer fechar; e adiar a garantia inteira para o 1A.2, que entregaria um
1A.1 com auditoria "melhor esforço" — uma trilha que às vezes falta é pior que nenhuma, porque induz
confiança que não se sustenta.

**Consequência**: a escrita da trilha entra no caminho crítico de toda operação registrável, com o
custo de uma inserção por operação. Em troca, o 1A.1 tem uma garantia que normalmente exigiria
sondagem, alerta e runbook para ser aproximada. Registrado em ADR-0005 rev.4.
