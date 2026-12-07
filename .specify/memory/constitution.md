<!--
Sync Impact Report
==================
Version change: template não preenchido → 1.0.0 (ratificação inicial)

Modified principles: nenhuma (o arquivo anterior era cópia literal do template, sem conteúdo)

Added principles:
  - I. Segurança por Padrão (NÃO NEGOCIÁVEL)
  - II. Segregação Multitenant Obrigatória (NÃO NEGOCIÁVEL)
  - III. LGPD, Mínimo Privilégio e Auditoria Imutável
  - IV. Integrações Multivendor Desacopladas
  - V. Operação Crítica com Humano no Circuito
  - VI. Observabilidade como Requisito de Produto
  - VII. Interface Operacional NOC/SRE

Added sections:
  - Qualidade, Testes e Compatibilidade
  - Decisões Arquiteturais e Fluxo de Trabalho

Removed sections: nenhuma

Deferred TODOs:
  - nenhum. O TODO(ADR_DIRECTORY) foi resolvido em 2026-08-25: docs/adr/ existe com ADR-0001 a 0007.

Sync Impact Report — emenda 1.1.0 (2026-08-26)
==============================================
Version change: 1.0.0 -> 1.1.0 (MINOR — orientação materialmente expandida)

Modified sections:
  - Qualidade, Testes e Compatibilidade: "a cobertura de testes MUST NOT regredir" era inaplicável
    em greenfield, onde não existe linha de base contra a qual medir regressão. Passa a exigir piso
    inicial obrigatório declarado no plano de cada incremento, com a proibição de regressão valendo
    a partir desse piso.

Rationale: o gate de qualidade do Incremento 1 (item CHK050) mostrou que a regra original não tinha
instrumento no primeiro incremento de um repositório novo — regra sem instrumento não é gate, é
intenção. Aprovada pelo responsável pelo produto em 2026-08-26.

Added principles: nenhum · Removed sections: nenhuma · Deferred TODOs adicionais: nenhum

Templates checked:
  - .specify/templates/constitution-template.md (source: core, sha256 ce754954…) — estrutura
    preservada, nenhuma alteração necessária na camada de template.
-->

# Plataforma NetOps Multivendor com IA — Constituição

Esta constituição governa o desenvolvimento da Plataforma NetOps Multivendor com IA da Renove
Tecnologia. Os princípios abaixo são permanentes e aplicam-se a toda especificação, plano, tarefa e
implementação do repositório.

## Core Principles

### I. Segurança por Padrão (NÃO NEGOCIÁVEL)

Credenciais, tokens, chaves privadas, community strings e configurações sensíveis MUST ser
referenciados por cofre de segredos ou mecanismo equivalente. MUST NOT ser persistidos em texto
claro, versionados no repositório, gravados em logs, expostos em telas, retornados por API ou
enviados como contexto ao assistente de IA.

Mascaramento MUST ser aplicado antes de exibir, indexar, exportar ou trafegar qualquer conteúdo de
configuração ou saída de comando. Criptografia em trânsito e em repouso é obrigatória para dados
operacionais, evidências e artefatos de execução.

Alteração que introduza segredo em código, fixture, seed, snapshot de teste ou arquivo de ambiente
versionado MUST ser bloqueada na revisão.

**Racional**: a plataforma detém acesso privilegiado a equipamentos de rede de terceiros. Um
segredo vazado compromete a rede do cliente, não apenas o produto.

#### Exceção nomeada — verificação de saúde de conector (ADR-0016, 2026-08-30)

Aprovada pelo responsável pelo produto. **É emenda, não tolerância**: fora dela, a proibição de
resolver valor de segredo na aplicação continua integral.

A aplicação MAY resolver o valor de uma credencial **exclusivamente** no fluxo interno de verificação
de conector, e somente depois de validar, nesta ordem: **RBAC, tenant, ambiente, conector, credencial
e allowlist de destino**. Falhar qualquer uma delas impede a leitura.

O valor resolvido MUST permanecer apenas em memória; MUST NOT entrar em log, resposta, trilha de
auditoria, fila, banco, arquivo ou métrica; MUST ser enviado somente ao worker pelo canal mTLS
interno; e MUST ser descartado pelo worker imediatamente após a conexão. Cada invocação MUST gerar
evento de auditoria **sanitizado**, sem valor e sem token. **Nenhuma rota HTTP pública** pode obter ou
devolver o segredo.

O caminho MUST ser **único e nomeado** — `apps/web/lib/connectors/secret-bridge.ts` — e a ausência de
um segundo chamador MUST ser verificada por teste. O risco não é o caminho existir; é ele ganhar
companhia.

Esta exceção **não** autoriza acesso do worker ao cofre, que permanece fechado por construção
(ADR-0010), nem leitura para exportação, tela, relatório ou assistente de IA. Estender o alcance dela
exige nova decisão registrada.

#### Exceção nomeada — validação de dispositivo (ADR-0019, 2026-08-31)

Segunda emenda ao Princípio I. A aplicação MAY resolver o valor de uma credencial **exclusivamente**
no fluxo interno de **validação de dispositivo**, após validar, nesta ordem: **RBAC, tenant,
ambiente, dispositivo, credencial, allowlist por ambiente e allowlist de instalação**. Falhar
qualquer guarda impede a leitura.

Os mesmos limites da exceção de conector aplicam-se integralmente. O caminho MUST ser **único e
nomeado** — `apps/web/lib/devices/secret-bridge.ts` — com teste que reprova segundo chamador. Esta
exceção **não** autoriza validação real até que o incremento implemente a fronteira; a emenda
registra a decisão antes do código.

### II. Segregação Multitenant Obrigatória (NÃO NEGOCIÁVEL)

Toda entidade persistida MUST carregar vínculo explícito de organização e ambiente. Consultas,
permissões, credenciais, logs, evidências, jobs, execuções e trilha de auditoria MUST ser isolados
por tenant.

Nenhuma query, worker, fila, cache ou integração pode operar sem escopo de tenant explícito.
Contexto de tenant MUST ser propagado do request até o worker e a chamada ao sistema externo.

Toda feature que leia ou grave dados MUST incluir teste automatizado de isolamento demonstrando que
o tenant A não enxerga nem age sobre dados do tenant B.

**Racional**: o produto opera dados de múltiplos clientes e provedores simultaneamente; vazamento
cruzado é falha contratual e regulatória, não apenas defeito funcional.

### III. LGPD, Mínimo Privilégio e Auditoria Imutável

A coleta de dados pessoais MUST limitar-se ao mínimo necessário à operação, com base legal,
retenção configurável e descarte definidos por contrato. Residência e acesso administrativo MUST ser
acordados com o cliente antes da implantação.

O controle de acesso é por perfil — Administrador da Plataforma, Gestor, Engenheiro, Analista NOC e
Leitor — e MUST ser aplicado também ao acesso a configurações, saídas de job, evidências e ao
contexto recuperado pelo assistente de IA. Usuários, conectores e contas de automação operam com o
menor privilégio suficiente.

A trilha de auditoria é **append-only**. Login, consulta de dado sensível, alteração de configuração
da plataforma, solicitação, aprovação, rejeição, execução e exportação MUST ser registrados com
ator, alvo, parâmetros mascarados, timestamps e resultado. Nenhum caminho de aplicação pode editar
ou apagar registro de auditoria.

**Racional**: a trilha só tem valor probatório se for íntegra; auditoria mutável é equivalente a
ausência de auditoria.

### IV. Integrações Multivendor Desacopladas

Nautobot, Oxidized, Nornir/NAPALM, AWX/Ansible, Batfish, ITSM, fontes de alerta e provedor de IA
MUST ser acessados por adaptadores que exponham interface de domínio própria. Chamadas diretas a
essas dependências espalhadas pela aplicação MUST NOT existir.

Cada adaptador MUST declarar contrato versionado, matriz de compatibilidade (fabricante, versão,
driver, comandos suportados) e tratamento explícito de falha para timeout, indisponibilidade,
resposta parcial, dado inválido e erro de autorização.

Degradação MUST ser sinalizada ao usuário. Dado desatualizado MUST NOT ser apresentado como atual —
a origem e a data da última atualização são obrigatórias. Ausência de suporte a um dispositivo ou
recurso MUST desabilitar a ação e explicar a limitação; falhar em silêncio é proibido.

**Racional**: a Renove integra em vez de recriar. O desacoplamento é o que permite trocar,
versionar e ampliar componentes sem reescrever o produto.

### V. Operação Crítica com Humano no Circuito

Ações de leitura e de escrita MUST ser distinguíveis visual e semanticamente. Toda ação que altere
dispositivo de rede MUST exigir confirmação contextual informando alvo, quantidade de dispositivos,
impacto estimado e aprovador, e MUST exigir aprovação de perfil autorizado conforme a política de
risco, com segregação entre solicitante e aprovador quando a política exigir.

IA e automação MUST NOT disparar ações de escrita autonomamente. A IA pode preparar uma solicitação;
o usuário revisa alvo, parâmetros e política antes do disparo.

Pré-checagens e pós-checagens são obrigatórias para ações de escrita. Todo playbook de risco alto
MUST declarar explicitamente se possui rollback, sob quais condições e qual aprovação adicional
exige. Execução parcial MUST ser reportada como parcial, detalhando alvos concluídos, falhos e não
iniciados — nunca resumida como sucesso.

Toda ação operacional crítica MUST ser rastreável de ponta a ponta: solicitação, decisão, execução,
resultado e evidência.

**Racional**: no MVP a rede do cliente é ambiente de produção de terceiros; reversibilidade e
autorização humana são a diferença entre automação e incidente.

### VI. Observabilidade como Requisito de Produto

Todo serviço, worker e conector MUST emitir logs estruturados sem segredos, métricas de saúde e
alertas para falha de conector, de execução e de autorização.

Todo fluxo MUST carregar identificador de correlação que atravesse evento, job, solicitação de
mudança, execução, pós-checagem e auditoria, permitindo reconstruir a cadeia completa.

Saúde de conectores, frescor do dado, falhas de sincronização e jobs pendentes MUST ser superfície
de produto visível ao operador, não apenas telemetria interna.

**Racional**: a confiança no produto depende de o operador saber quando o dado não é confiável;
observabilidade escondida em dashboards de engenharia não cumpre esse papel.

### VII. Interface Operacional NOC/SRE

As interfaces MUST ser projetadas para turno de NOC: alta densidade de informação, varredura rápida,
busca por hostname/IP/site/tag e filtros persistentes e visíveis.

Severidade, risco, estado e frescor do dado MUST ter rótulo textual. Cor MUST NOT ser o único meio
de comunicar significado. Navegação por teclado e contraste adequado são obrigatórios em diffs,
listas, linhas do tempo e fluxos de aprovação.

Toda recomendação de IA MUST exibir evidências com referência à origem, data do dado, limitações da
análise e linguagem de incerteza quando não houver prova. Hipótese MUST ser rotulada como hipótese.

**Racional**: o usuário decide sob pressão de incidente; ambiguidade de severidade ou de origem do
dado se converte diretamente em erro operacional.

## Qualidade, Testes e Compatibilidade

Toda alteração MUST incluir testes proporcionais ao risco que introduz:

- **Risco crítico** — segredos, tenancy, RBAC, auditoria, aprovação e ações de escrita em
  dispositivo: testes unitários, testes de integração e casos negativos de autorização e de
  isolamento entre tenants.
- **Risco médio** — adaptadores de integração, normalização multivendor, classificação e diff de
  configuração: testes de contrato com fixtures reais por fabricante e cobertura dos caminhos de
  falha declarados pelo adaptador.
- **Risco baixo** — apresentação e componentes de interface: testes de comportamento observável,
  incluindo estados de erro, vazio e dado desatualizado.

Todo incremento MUST declarar no seu plano um **piso inicial de cobertura**, com valor numérico e
método de medição. O piso é obrigatório e o incremento não converge abaixo dele.

A partir do piso declarado, a cobertura MUST NOT regredir. Qualquer redução exige aprovação explícita
registrada na revisão, com justificativa e plano de recomposição. Elevar o piso entre incrementos é
permitido; baixá-lo exige a mesma aprovação de uma regressão.

Contratos de API de produto e de adaptador são versionados. Quebra de compatibilidade MUST exigir
aprovação explícita e nota de migração; alteração incompatível silenciosa é proibida.

Nenhum playbook de escrita pode ser habilitado em piloto ou produção sem revisão de segurança
registrada.

## Decisões Arquiteturais e Fluxo de Trabalho

Decisão arquitetural relevante — nova dependência ou componente integrado, mudança de fronteira de
serviço, alteração de modelo de dados, estratégia de tenancy, escolha ou troca de provedor de IA,
mudança de contrato de integração, política de retenção — MUST ser registrada como ADR em
`docs/adr/NNNN-titulo.md`.

Cada ADR MUST declarar contexto, opções consideradas, decisão, **trade-offs** e impacto explícito em
**segurança, desempenho, escalabilidade e operação**, além de consequências e status.

A revisão de alterações MUST verificar conformidade com esta constituição. Violação sem ADR aprovado
bloqueia a integração. Complexidade adicional MUST ser justificada; "integrar antes de recriar" é a
posição padrão do produto.

## Governance

Esta constituição supera práticas informais e convenções ad hoc do repositório. Em conflito, ela
prevalece.

`docs/product/PRD-NetOps-MVP.md` é a referência estratégica do produto. MUST NOT ser alterado sem
solicitação explícita do responsável pelo produto. Divergência entre especificação e PRD é resolvida
a favor do PRD ou por atualização formal e explícita do PRD.

Emendas a esta constituição exigem proposta escrita com justificativa, avaliação de impacto sobre
especificações e planos existentes, aprovação do responsável pelo produto e atualização deste
arquivo pelo fluxo `/speckit-constitution`.

O versionamento segue semântica estrita:

- **MAJOR** — remoção ou redefinição incompatível de princípio ou regra de governança.
- **MINOR** — novo princípio ou seção, ou expansão material de orientação existente.
- **PATCH** — clarificação, redação, correção tipográfica ou refinamento não semântico.

A conformidade é verificada em `/speckit-analyze` e na revisão de alterações. Conflito com princípio
é classificado como CRITICAL e exige ajuste da especificação, do plano ou das tarefas — nunca
diluição, reinterpretação ou omissão silenciosa do princípio. Mudança em um princípio só pode
ocorrer por emenda explícita desta constituição.

**Version**: 1.1.0 | **Ratified**: 2026-08-25 | **Last Amended**: 2026-08-26
