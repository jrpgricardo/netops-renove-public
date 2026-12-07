
# Plataforma NetOps Multivendor com IA — MVP

### TL;DR

A Plataforma NetOps Multivendor com IA da Renove Tecnologia centraliza visibilidade, inventário, backup de configurações, detecção de mudanças, diagnóstico assistido e automação segura para ambientes de rede heterogêneos. O MVP adotará uma arquitetura pragmática: Nautobot como fonte de verdade, Oxidized para configurações, Nornir/NAPALM para coleta e ações operacionais, AWX/Ansible para automações governadas e Batfish para validação pré-mudança.

O diferencial proprietário será a camada Renove: experiência unificada, modelo de contexto operacional, correlação de eventos e incidentes, recomendações assistidas por IA, governança e trilha auditável de mudanças. O público inicial são equipes de NOC, engenharia e gestão de redes que operam dispositivos de múltiplos fabricantes e hoje dependem de ferramentas isoladas, planilhas e execução manual.

---

## Contexto e decisão de produto

### Problema

Ambientes corporativos e provedores de serviços frequentemente combinam equipamentos Cisco, Fortinet, Juniper, MikroTik, Huawei, HPE/Aruba e outros fabricantes. Informações críticas ficam fragmentadas entre planilhas, sistemas de monitoramento, scripts, backups dispersos e conhecimento tácito de especialistas. Isso aumenta o tempo de diagnóstico, torna mudanças arriscadas, dificulta auditorias e reduz a previsibilidade operacional.

A Renove não deve reconstruir produtos maduros de inventário, backup ou automação. O produto deve orquestrar e contextualizar essas capacidades, reduzindo a carga cognitiva da equipe e tornando operações repetíveis, explicáveis e seguras.

### Decisão arquitetural para o MVP

| Necessidade | Componente adotado | Responsabilidade no MVP |
| --- | --- | --- |
| Fonte de verdade e inventário | Nautobot | Dispositivos, sites, racks, interfaces, IPAM, relacionamentos e estado desejado |
| Backup, histórico e diffs de configuração | Oxidized | Coleta programada, versionamento e comparação de configurações |
| Coleta operacional e ações rápidas | Nornir/NAPALM | Conexão multivendor, comandos normalizados, facts e execução pontual |
| Automação controlada | AWX/Ansible | Workflows aprováveis, credenciais, inventário dinâmico, execução e logs |
| Validação e simulação de rede | Batfish | Análise de configuração, reachability e verificação pré-mudança |
| Diferencial Renove | Camada proprietária | UX, APIs de produto, correlação, IA, recomendações, aprovação, políticas e auditoria |

### Princípios

* Integrar antes de recriar: a Renove consome e coordena componentes comprovados.
* Segurança por padrão: nenhuma mudança é aplicada sem identidade, autorização, política e evidência.
* Humano no circuito: a IA recomenda e explica; ações de escrita exigem aprovação no MVP.
* Multivendor como requisito central: a experiência deve ocultar particularidades quando possível, sem apagar o contexto técnico.
* Fonte de verdade explícita: dados possuem dono, origem, atualização e nível de confiança.
* Observabilidade e auditoria de ponta a ponta: toda coleta, recomendação, aprovação e execução é rastreável.
* Adoção incremental: o cliente deve obter valor inicialmente com poucos dispositivos e poucos conectores.

---

## Goals

### Business Goals

* Validar, em até seis meses após o início do piloto, a disposição de clientes de médio porte ou provedores a adotar uma camada unificada de NetOps multivendor.
* Reduzir o tempo necessário para demonstrar valor inicial para até cinco dias úteis após o acesso técnico e as credenciais estarem disponíveis.
* Converter pelo menos dois pilotos qualificados em contratos recorrentes ou expansão formal do escopo após a validação do MVP.
* Criar uma base reutilizável de conectores, playbooks, políticas e conhecimento operacional que reduza o esforço de implantação por novo cliente.
* Posicionar a Renove em inteligência operacional e governança de rede, e não como fornecedora genérica de monitoramento ou backup.

### User Goals

* Consultar, em uma única interface, dispositivos, localização, fabricante, sistema operacional, status de coleta e configuração mais recente.
* Identificar mudanças de configuração relevantes, com diff compreensível, responsável, horário, impacto estimado e vínculo com ticket ou mudança.
* Diagnosticar um incidente com contexto consolidado e recomendações explicáveis, sem alternar entre múltiplas ferramentas.
* Executar verificações e automações aprovadas de forma padronizada, com escopo claro e reversibilidade quando aplicável.
* Validar regras críticas de conectividade antes de aplicar uma alteração de rede.

### Non-Goals

* Substituir integralmente uma plataforma de NMS, SIEM, ITSM, CMDB ou observabilidade no MVP.
* Criar uma nova solução própria de inventário, backup de configuração, motor de automação ou emulador de rede.
* Permitir mudanças autônomas disparadas por IA ou automação sem aprovação humana no MVP.
* Cobrir todos os fabricantes, versões e recursos de rede desde o lançamento inicial.
* Oferecer gestão completa de Wi-Fi, SD-WAN, datacenter e segurança avançada em profundidade na primeira versão.

---

## Personas e User Stories

### Analista de NOC

* Como analista de NOC, quero visualizar os dispositivos afetados e seus dados essenciais em um único painel, para iniciar o diagnóstico sem procurar em planilhas ou sistemas distintos.
* Como analista de NOC, quero receber uma linha do tempo de eventos, mudanças e falhas de coleta, para correlacionar possíveis causas de um incidente.
* Como analista de NOC, quero executar verificações de leitura aprovadas, para confirmar hipóteses sem depender de acesso manual ao equipamento.
* Como analista de NOC, quero registrar a evidência de diagnóstico e encaminhar o caso, para manter continuidade entre turnos.

### Engenheiro de Redes

* Como engenheiro de redes, quero comparar versões de configuração e filtrar alterações relevantes, para investigar desvios e erros rapidamente.
* Como engenheiro de redes, quero validar uma mudança proposta contra políticas de reachability, para reduzir risco antes da janela de mudança.
* Como engenheiro de redes, quero executar playbooks versionados com parâmetros e pré-checagens, para padronizar tarefas multivendor.
* Como engenheiro de redes, quero revisar recomendações de IA com evidências e fontes, para decidir com segurança se devo agir.

### Gestor de Infraestrutura ou Redes

* Como gestor, quero visualizar inventário, cobertura de backup, mudanças recentes e riscos operacionais, para acompanhar a saúde do serviço.
* Como gestor, quero aprovar ou reprovar mudanças de maior impacto, para garantir governança e segregação de responsabilidades.
* Como gestor, quero consultar trilhas de auditoria e relatórios, para responder a auditorias internas, clientes e requisitos de conformidade.

### Administrador da Plataforma

* Como administrador, quero configurar integrações, credenciais, conectores, RBAC e políticas, para operar a plataforma de acordo com o ambiente do cliente.
* Como administrador, quero acompanhar saúde dos conectores e jobs, para detectar falhas de sincronização e coleta antes que comprometam a confiança nos dados.

---

## Escopo do MVP

### Capacidades entregues

1. Onboarding de organizações, usuários, sites e dispositivos selecionados.
2. Sincronização de inventário com Nautobot e exibição de uma visão unificada de ativos.
3. Integração com Oxidized para status de backup, versões e diffs de configuração.
4. Coleta sob demanda de fatos e comandos de leitura via Nornir/NAPALM.
5. Catálogo inicial de playbooks AWX/Ansible com execução controlada e registro de resultado.
6. Integração com Batfish para validações pré-mudança limitadas a casos críticos definidos.
7. Centro de mudanças, incidentes e recomendações com trilha de evidências.
8. Assistente de IA baseado em contexto recuperado e permissões do usuário.
9. RBAC, aprovação, auditoria e políticas básicas de execução.
10. Painel operacional e relatórios iniciais de cobertura, mudanças e risco.

### Escopo técnico inicial recomendado

* Suporte prioritário: Cisco IOS/IOS-XE, Fortinet FortiOS, MikroTik RouterOS e Juniper Junos, sujeito à validação dos drivers e comandos selecionados.
* Primeiro piloto: 50 a 300 dispositivos, até 10 sites e um conjunto de 5 a 10 playbooks de alto valor.
* Topologias e regras Batfish: iniciar por sites ou domínios críticos com arquivos de configuração completos e casos de teste explícitos.
* Integrações opcionais por piloto: uma ferramenta ITSM e uma fonte de alertas/monitoramento, após a fundação estar estável.

---

## Functional Requirements

### 1\. Fundação, identidade e tenancy (Prioridade: P0)

* Organização e ambiente: permitir separar clientes, ambientes e unidades operacionais, garantindo isolamento lógico de dados e credenciais.
* Autenticação: suportar login local seguro no MVP e preparar integração futura com provedor de identidade corporativo.
* RBAC: disponibilizar os papéis Administrador da Plataforma, Gestor, Engenheiro, Analista NOC e Leitor, com permissões por organização e ação.
* Auditoria: registrar login, consulta de dados sensíveis, alteração de configuração da plataforma, execução, aprovação, rejeição e exportação.
* Gestão de segredos: armazenar referências a credenciais e nunca expor senhas, chaves privadas ou tokens em telas, logs ou respostas da IA.

### 2\. Inventário e fonte de verdade (Prioridade: P0)

* Sincronização Nautobot: importar organizações, sites, racks quando aplicável, dispositivos, interfaces, endereços IP, plataformas, tags e status operacional cadastrado.
* Mapeamento de dados: manter identificador externo, última sincronização, origem, campos normalizados e indicador de conflito.
* Catálogo de dispositivos: permitir busca por hostname, IP, site, fabricante, função, tag, status e plataforma.
* Perfil de dispositivo: apresentar atributos de inventário, interfaces, endereços, links conhecidos, status de backup, últimas mudanças, últimas coletas e ações disponíveis.
* Frescor do dado: sinalizar dados desatualizados, falhas de sincronização e registros incompletos; a plataforma não deve apresentar dado antigo como atual.
* Conflitos: tratar o Nautobot como fonte canônica para inventário no MVP; alterações estruturais feitas na Renove devem ser bloqueadas ou encaminhadas como solicitação, não gravadas diretamente.

### 3\. Configurações, backup e diffs (Prioridade: P0)

* Integração Oxidized: listar dispositivos monitorados, resultado e data do último backup, erro mais recente e versão disponível.
* Visualização de configuração: exibir configuração atual mascarando segredos conhecidos e restringindo acesso a perfis autorizados.
* Comparação de versões: permitir comparar duas versões, destacar linhas adicionadas, removidas e modificadas, e filtrar por termos técnicos.
* Classificação de mudança: aplicar regras iniciais para categorizar alterações como interface, roteamento, ACL/firewall, VPN, identidade, sistema ou desconhecida.
* Relevância: marcar mudanças potencialmente sensíveis, como alteração de rota default, política de acesso, VLAN, BGP, credenciais ou NTP, para revisão humana.
* Linha do tempo: vincular o diff a coletas, execuções, incidentes e solicitações de mudança quando houver identificador correlacionável.

### 4\. Coleta e diagnóstico operacional (Prioridade: P0)

* Jobs de leitura: executar coleta sob demanda de fatos normalizados, status de interface, rotas, vizinhos e disponibilidade de comandos por plataforma.
* Seleção de alvo: permitir selecionar um dispositivo, grupo por tag/site/plataforma ou uma lista explícita; sempre mostrar a quantidade de alvos antes da execução.
* Normalização: persistir resultados estruturados quando suportados por NAPALM e preservar saída bruta com retenção limitada para análise.
* Diagnóstico guiado: oferecer verificações predefinidas para indisponibilidade de dispositivo, interface degradada, alteração recente e perda de reachability.
* Limites operacionais: controlar concorrência, timeout, taxa de conexão e tentativas para evitar impacto na rede.
* Resultado: apresentar sucesso, falha, dados indisponíveis, duração, executor, alvos e evidências de cada job.

### 5\. Automações controladas (Prioridade: P0)

* Catálogo de playbooks: publicar playbooks AWX aprovados, com descrição, finalidade, plataformas suportadas, risco, pré-requisitos, parâmetros e proprietário técnico.
* Execução de leitura e escrita: distinguir visualmente ações não invasivas de ações que alteram dispositivos.
* Aprovação: exigir aprovação de perfil autorizado para ações de escrita; o solicitante não pode aprovar a própria solicitação quando a política exigir segregação.
* Pré-checagens: antes de ações de escrita, executar validação de acesso, alvo elegível, backup recente, dados obrigatórios e validações específicas do playbook.
* Pós-checagens: executar verificações definidas pelo playbook, registrar resultado e capturar backup/diff quando aplicável.
* Interrupção: permitir cancelar jobs ainda não iniciados; jobs em execução devem seguir a capacidade segura do AWX e informar o estado real.
* Rollback: playbooks com risco alto devem declarar explicitamente se possuem rollback, em que condições e qual aprovação adicional é necessária.

### 6\. Validação pré-mudança com Batfish (Prioridade: P1)

* Workspace por escopo: carregar snapshots de configuração associados a um ambiente, site ou domínio de rede.
* Casos de teste: suportar inicialmente reachability entre origem/destino, verificação de rota e detecção de interfaces ou sessões críticas afetadas.
* Validação de proposta: receber uma alteração de configuração preparada em pipeline ou snapshot, executar testes selecionados e comparar resultados com a linha de base.
* Relatório: apresentar regra testada, resultado, dispositivos envolvidos, hipóteses, limitações de parsing e evidências técnicas.
* Gate de mudança: permitir configurar políticas que bloqueiem encaminhamento para aprovação ou execução quando uma validação crítica falhar.
* Limitação explícita: um resultado positivo não substitui revisão de engenharia; a tela deve informar cobertura e limitações da análise.

### 7\. Centro operacional, incidentes e correlação (Prioridade: P1)

* Painel inicial: exibir cobertura de inventário, sucesso de backup, falhas de coleta, mudanças recentes, jobs pendentes e recomendações abertas.
* Evento operacional: criar um registro unificado para alerta importado, falha de job, mudança detectada ou análise iniciada manualmente.
* Linha do tempo: consolidar eventos por dispositivo, site e período, ordenados por tempo e fonte.
* Correlação baseada em regras: associar inicialmente eventos próximos no tempo e no mesmo dispositivo/site, incluindo mudanças de configuração anteriores ao incidente.
* Incidente: permitir abrir, atribuir, comentar, alterar severidade, anexar evidências e encerrar com causa provável e ação tomada.
* ITSM: preparar modelo de integração para criar ou vincular ticket por API; a implementação do conector será priorizada conforme o piloto.

### 8\. Assistente de IA Renove (Prioridade: P1)

* Perguntas em linguagem natural: permitir perguntas sobre dispositivo, site, alterações recentes, jobs, incidentes e procedimentos aprovados.
* Contexto recuperado: responder apenas com dados autorizados do usuário, provenientes de inventário, diffs, jobs, incidentes, documentação e políticas indexadas.
* Evidências: cada resposta operacional deve apresentar links ou referências para os registros de origem e indicar a data dos dados.
* Resumo de mudança: gerar explicação em linguagem operacional de um diff, incluindo impacto potencial, incertezas e recomendações de validação.
* Hipóteses de incidente: sugerir hipóteses ordenadas por evidência, sem declarar causalidade como fato quando não houver prova.
* Ação assistida: a IA pode preparar uma solicitação de coleta, playbook ou validação, mas o usuário deve revisar alvo, parâmetros e política antes do disparo.
* Segurança: bloquear instruções que tentem revelar segredos, burlar autorização ou executar ações fora do catálogo permitido.
* Feedback: registrar avaliação do usuário, correção sugerida e se a recomendação foi usada, para melhoria contínua.

### 9\. Governança, risco e auditoria (Prioridade: P0)

* Política de risco: classificar playbooks e mudanças como baixo, médio ou alto risco com base em tipo de ação, escopo, criticidade e janela.
* Janela de mudança: permitir informar período, justificativa, ticket, plano de rollback e aprovadores para ações de escrita.
* Registro imutável: registrar solicitação, parâmetros mascarados, decisões, executor, timestamps, resultados, diffs e evidências pós-checagem.
* Exportação: permitir exportar relatório de auditoria por período, usuário, dispositivo, site e tipo de ação.
* Retenção: definir políticas configuráveis para logs, saídas de comandos, evidências e dados de configuração conforme contrato e conformidade.

### 10\. Relatórios e administração (Prioridade: P1)

* Relatório de cobertura: dispositivos sincronizados, monitorados pelo Oxidized, com backup recente, com credencial válida e com dados incompletos.
* Relatório de mudanças: quantidade por período, categoria, dispositivo, site, autor conhecido/desconhecido e mudanças de alto risco.
* Relatório de automação: execuções, taxa de sucesso, duração, falhas por playbook e volume de intervenção manual evitada.
* Saúde de conectores: status, última sincronização, erro e próximos passos para Nautobot, Oxidized, AWX e Batfish.

---

## User Experience

### Entry Point & First-Time User Experience

* O administrador acessa a plataforma e cria ou seleciona a organização e o ambiente do cliente.
* Um assistente de implantação guia a conexão com Nautobot, Oxidized, AWX e Batfish, validando conectividade, permissões mínimas e disponibilidade de API.
* A plataforma executa uma sincronização inicial e apresenta um relatório de cobertura: dispositivos descobertos, dispositivos sem backup, inconsistências e conectores com falha.
* O administrador define papéis, grupos de dispositivos, janelas de mudança e o catálogo inicial de playbooks.
* O primeiro usuário operacional recebe uma visão orientada a prioridades, não uma tela vazia: itens com coleta falha, mudanças recentes e dispositivos sem cobertura.

### Core Experience

* Passo 1: localizar contexto operacional.
  * O usuário pesquisa por hostname, IP, site, tag ou incidente.
  * A busca sugere entidades e mantém filtros visíveis.
  * Ao abrir um dispositivo, a plataforma apresenta inventário, estado de dados, últimas alterações, backups e ações permitidas ao perfil.

* Passo 2: investigar alteração ou incidente.
  * O usuário abre um evento ou cria uma investigação.
  * A linha do tempo mostra alerta, falhas de job, alterações de configuração, coletas e ações humanas no período.
  * O usuário pode solicitar diagnóstico guiado ou consultar o assistente de IA.
  * A IA apresenta hipóteses e evidências; saídas incertas são identificadas como hipótese.

* Passo 3: comparar configurações.
  * O usuário seleciona duas versões ou usa a comparação sugerida após uma mudança.
  * O diff destaca a categoria provável da alteração e sinaliza itens sensíveis.
  * O usuário adiciona o diff ao incidente ou à solicitação de mudança e pode pedir um resumo técnico à IA.

* Passo 4: propor e validar uma mudança.
  * O engenheiro escolhe um playbook aprovado ou inicia uma solicitação a partir de uma recomendação.
  * A interface informa risco, alvo, pré-requisitos, parâmetros, necessidade de ticket, aprovação e rollback.
  * Antes da execução, a plataforma realiza pré-checagens e, para mudanças aplicáveis, executa testes Batfish.
  * Falhas críticas impedem o avanço conforme política; o usuário recebe detalhes e pode ajustar a proposta.

* Passo 5: aprovar e executar.
  * Um aprovador recebe a solicitação com justificativa, impacto, resultado de validação e escopo.
  * Ao aprovar, a execução é enviada ao AWX e acompanhada em tempo real por estados simples: aguardando, em execução, concluída, falhou ou cancelada.
  * Parâmetros sensíveis permanecem mascarados.

* Passo 6: verificar e encerrar.
  * A plataforma dispara pós-checagens, atualiza a linha do tempo e solicita backup/diff quando aplicável.
  * O usuário revisa evidências, registra resultado e vincula ou encerra o incidente/ticket.
  * O relatório de auditoria fica disponível para consulta e exportação.

### Advanced Features & Edge Cases

* Dispositivo sem driver suportado: exibir o ativo e sua origem, mas desabilitar ações incompatíveis e explicar a limitação.
* Falha de credencial: não expor detalhes sensíveis; apresentar diagnóstico orientado ao administrador e bloquear retentativas agressivas.
* Divergência entre fontes: indicar campos conflitantes e a precedência definida, preservando a fonte original para análise.
* Dados desatualizados: exibir data de última atualização e impedir conclusões automáticas da IA quando o frescor estiver abaixo do limite configurado.
* Execução parcial: detalhar quais alvos concluíram, falharam ou não iniciaram; não resumir uma execução parcial como sucesso.
* Falha de pós-checagem: marcar mudança como requer atenção, criar evento operacional e não inferir rollback automático.
* Indisponibilidade de integração: preservar dados históricos, sinalizar degradação e impedir ações que não possam ser auditadas.

### UI/UX Highlights

* Interface em português do Brasil, com termos técnicos preservados quando forem padrão de mercado.
* Indicadores consistentes de risco, estado e frescor do dado; cor nunca deve ser o único meio de comunicação.
* Ações de escrita devem exigir confirmação contextual com alvo, quantidade de dispositivos, impacto e aprovador.
* Diffs devem ser legíveis, pesquisáveis e acessíveis por teclado.
* Todas as recomendações de IA devem exibir evidências, limitações e ação seguinte sugerida.
* Layout responsivo para consulta e aprovação; operações complexas são otimizadas para desktop.

---

## Narrative

Marina inicia seu turno no NOC e encontra um alerta de indisponibilidade intermitente em uma filial. Antes da plataforma, ela abriria o monitoramento, procuraria a planilha de inventário, pediria acesso ao backup de configuração e tentaria descobrir se alguém alterou o roteador durante a madrugada. O processo consumiria tempo e dependeria de mensagens em diferentes canais.

Na Plataforma NetOps da Renove, Marina pesquisa pelo IP do circuito. Em um único perfil, ela vê que o equipamento é um roteador Cisco da filial, que o último backup foi concluído há duas horas e que uma alteração de rota e ACL foi detectada quarenta minutos antes do primeiro alerta. A linha do tempo também mostra uma execução de automação autorizada. O assistente de IA resume o diff, relaciona a mudança ao incidente como hipótese e aponta os registros que sustentam a análise.

Marina executa uma verificação de leitura aprovada, confirma a perda de reachability para um destino crítico e encaminha a investigação ao engenheiro com todas as evidências. O engenheiro prepara uma correção por playbook, valida o caminho no Batfish e submete a mudança para aprovação. Após a execução, a plataforma registra pós-checagens e um novo backup.

A filial volta a operar, e o gestor recebe uma visão clara do ocorrido, do controle aplicado e da evidência de recuperação. A Renove transforma uma sequência manual e incerta em uma operação rastreável, segura e mais rápida.

---

## Success Metrics

### User-Centric Metrics

* Tempo mediano até o primeiro diagnóstico: reduzir em 30% no piloto, medido entre abertura de evento e registro da primeira hipótese com evidência.
* Tempo mediano de localização de ativo: até 60 segundos para encontrar um dispositivo por hostname ou IP em testes de aceitação.
* Adoção semanal: pelo menos 70% dos usuários operacionais ativos semanalmente durante o piloto.
* Utilidade da IA: pelo menos 60% das recomendações avaliadas como úteis ou muito úteis por usuários habilitados.
* Satisfação operacional: CSAT mínimo de 4,0/5 ao fim do piloto.

### Business Metrics

* Tempo de implantação inicial: até cinco dias úteis após pré-requisitos atendidos.
* Cobertura de backup: pelo menos 90% dos dispositivos no escopo com backup bem-sucedido no período configurado.
* Automação controlada: pelo menos 30% das tarefas repetitivas selecionadas executadas por playbook no piloto.
* Conversão: pelo menos dois pilotos evoluindo para contratação recorrente ou ampliação de escopo.

### Technical Metrics

* Disponibilidade mensal da camada Renove: 99,5%, excluindo janelas de manutenção comunicadas e indisponibilidade de sistemas externos.
* Taxa de sucesso de sincronização de inventário: 98% ou mais em execuções sem erro externo identificável.
* Latência de consulta de inventário e dispositivo: p95 inferior a 2 segundos para dados já sincronizados.
* Conclusão de jobs de leitura: taxa de sucesso superior a 95% em dispositivos com conectividade e credenciais válidas.
* Rastreabilidade: 100% das execuções de escrita possuem solicitante, aprovador quando exigido, alvo, parâmetros mascarados, resultado e timestamps.

### Tracking Plan

* `login_succeeded`, `login_failed`
* `connector_sync_started`, `connector_sync_completed`, `connector_sync_failed`
* `device_viewed`, `inventory_search_performed`
* `config_diff_viewed`, `config_change_flagged`
* `diagnostic_started`, `diagnostic_completed`
* `ai_question_submitted`, `ai_response_viewed`, `ai_feedback_submitted`
* `change_requested`, `change_approved`, `change_rejected`, `change_executed`
* `precheck_completed`, `batfish_validation_completed`, `postcheck_completed`
* `incident_created`, `incident_updated`, `incident_resolved`
* `audit_report_exported`

---

## Technical Considerations

### Arquitetura lógica

* Camada de experiência Renove: aplicação web, API de produto, busca, dashboards, centro de eventos, governança e assistente de IA.
* Camada de orquestração: serviços assíncronos para sincronização, coleta, ingestão de eventos, normalização, políticas e disparo de integrações.
* Sistemas especializados: Nautobot, Oxidized, AWX e Batfish permanecem responsáveis por seus domínios primários.
* Banco de dados operacional Renove: armazena entidades normalizadas necessárias à experiência, referências às fontes, eventos, resultados de jobs, auditoria e metadados; não deve substituir arbitrariamente a fonte canônica.
* Armazenamento de evidências: saídas de jobs e artefatos devem ter criptografia, retenção, controle de acesso e mascaramento definidos.

### Modelo de dados mínimo

* Organização, usuário, papel, ambiente e política.
* Dispositivo, site, interface, endereço IP, plataforma, tag e relação de origem externa.
* Snapshot/configuração, versão, diff, categoria de mudança e classificação de risco.
* Evento, incidente, evidência, comentário, vínculo de ticket e linha do tempo.
* Playbook, versão, parâmetro, solicitação de mudança, aprovação, execução, pré-checagem e pós-checagem.
* Validação Batfish, snapshot, caso de teste, resultado, limitação e vínculo com mudança.
* Conversa de IA, contexto recuperado, fonte, feedback e registro de segurança.

### Integration Points

* Nautobot: API para inventário e IPAM; inventário dinâmico pode alimentar AWX quando aplicável.
* Oxidized: API ou repositório de configurações, conforme o modo suportado no ambiente do cliente.
* Nornir/NAPALM: workers isolados para tarefas de leitura e ações pontuais controladas.
* AWX/Ansible: API para templates, launches, status, artefatos e inventário.
* Batfish: API para snapshots e questões de análise.
* ITSM e monitoramento: integração por API/webhook, priorizada para a ferramenta usada no piloto.
* Provedor de IA: integração desacoplada por gateway, permitindo substituição e aplicação de controles de privacidade.

### Data Storage & Privacy

* Criptografar dados em trânsito e em repouso.
* Segredos devem ser referenciados em cofre de segredos ou mecanismo equivalente; a aplicação não deve armazená-los em texto claro.
* Aplicar RBAC também no acesso a configurações, outputs e contexto enviado ao assistente de IA.
* Mascarar padrões de senha, community strings, tokens, chaves e outros segredos antes de exibir, indexar ou enviar a serviços de IA.
* Manter segregação lógica forte por organização e testes automatizados de isolamento de tenant.
* Definir com o cliente a residência de dados, prazo de retenção, descarte e acesso administrativo.
* Para uso de IA externa, enviar apenas o contexto mínimo necessário e adotar configuração que impeça retenção para treinamento, quando disponível e contratualmente aplicável.

### Segurança e controles operacionais

* Princípio do menor privilégio para usuários, conectores e contas de automação.
* Acesso de conectores por rede segmentada e allowlists quando possível.
* Assinatura ou versionamento controlado de playbooks; somente versões aprovadas podem ser executadas em produção.
* Rate limiting, timeout, filas e limites de concorrência para proteger equipamentos de rede.
* Logs estruturados, métricas e alertas para falhas de conectores, execução e autorização.
* Revisão de segurança antes de habilitar qualquer playbook de escrita no piloto.

### Escalabilidade & Performance

* Processamento assíncrono para sincronizações, backup metadata, coletas e execuções.
* Workers escaláveis horizontalmente para Nornir e ingestão, com limites por tenant e por domínio de rede.
* Cache de leitura para inventário e detalhes de dispositivos, sempre exibindo a data de atualização.
* O MVP deve ser validado até 300 dispositivos por cliente piloto; acima desse patamar exige teste de carga e plano de capacidade.

### Potential Challenges

* Qualidade incompleta do inventário no Nautobot pode limitar a automação e a correlação inicial.
* Drivers multivendor podem ter diferentes níveis de suporte e normalização; a matriz de compatibilidade deve ser explícita.
* Configurações complexas ou recursos proprietários podem reduzir a cobertura de parsing do Batfish.
* Mudanças feitas fora da plataforma precisam ser detectadas e apresentadas, mas nem sempre terão autor identificável.
* A IA pode produzir hipóteses incorretas; evidência, linguagem de incerteza e aprovação humana são requisitos obrigatórios.
* Licenciamento, operação e suporte dos componentes integrados devem ser avaliados na etapa de arquitetura e contrato.

---

## Requisitos não funcionais

* Disponibilidade: objetivo de 99,5% para a camada Renove no MVP.
* Segurança: autenticação, RBAC, segregação por tenant, logs de auditoria e mascaramento de segredos obrigatórios.
* Usabilidade: tarefas críticas de consulta, diff e aprovação devem ser concluídas sem conhecimento prévio de cada ferramenta integrada.
* Acessibilidade: navegação por teclado, contraste adequado, textos de estado e feedback não dependente exclusivamente de cores.
* Observabilidade: cada serviço e conector deve emitir logs estruturados, métricas de saúde e correlação por execução.
* Recuperação: backups de dados da camada Renove e procedimento documentado de restauração; as fontes especializadas mantêm seus próprios mecanismos de recuperação.
* Compatibilidade: suporte aos navegadores corporativos modernos definidos no início do projeto.

---

## Critérios de aceitação do MVP

* Um administrador consegue conectar Nautobot e sincronizar um conjunto de dispositivos com resultado e erro visíveis.
* Um operador consegue localizar um dispositivo por hostname ou IP e visualizar fonte, data de atualização, site, plataforma e status de backup.
* Um engenheiro consegue comparar duas configurações, identificar linhas alteradas e anexar a evidência a um incidente ou mudança.
* Um usuário autorizado consegue disparar uma coleta de leitura para um alvo permitido e consultar o resultado auditável.
* Uma ação de escrita exige solicitação e aprovação conforme política, executa via AWX e registra pré e pós-checagens.
* Uma validação Batfish para um cenário acordado é executada antes de uma mudança e seu resultado é apresentado com limitações.
* O assistente de IA responde uma pergunta operacional usando fontes permitidas e exibe as evidências associadas.
* Um gestor consegue exportar uma trilha de auditoria de mudanças e execuções por período.

---

## Dependências e decisões a fechar antes do desenvolvimento

* Confirmar o ambiente de implantação: hospedado pela Renove, instalado no cliente ou modelo híbrido.
* Selecionar os fabricantes e versões presentes no primeiro piloto para fechar a matriz de suporte.
* Validar APIs, licenças e método de acesso de Nautobot, Oxidized, AWX e Batfish no ambiente alvo.
* Definir a ferramenta ITSM e a fonte de alertas prioritárias do piloto, se aplicável.
* Definir políticas de retenção, classificação de dados e requisitos contratuais de uso de IA.
* Aprovar os 5 a 10 playbooks iniciais, seus donos técnicos, pré/pós-checagens e critérios de rollback.
* Definir os 3 a 5 casos Batfish com maior impacto operacional para o cliente piloto.

---

## Milestones & Sequencing

### Project Estimate

Médio: 6 a 8 semanas para um MVP técnico demonstrável em ambiente controlado, seguido de 3 a 4 semanas de piloto assistido. O prazo pressupõe acesso rápido aos ambientes integrados, um escopo de fabricantes limitado e playbooks previamente selecionados.

### Team Size & Composition

Time enxuto de 3 a 4 pessoas:

* Product Lead / Arquiteto de Solução: priorização, descoberta com piloto, decisões de integração e critérios de aceite.
* Engenheiro Full-stack / Plataforma: experiência web, APIs de produto, dados, RBAC e orquestração.
* Engenheiro de Automação e Redes: conectores, Nornir/NAPALM, AWX, playbooks, testes multivendor e Batfish.
* Designer de Produto em dedicação parcial: fluxos críticos, estados operacionais, usabilidade e validação com usuários.

### Suggested Phases

Fase 0 — Preparação e recorte do piloto (1 semana)

* Responsáveis: Product Lead e Engenheiro de Automação.
* Entregáveis:
  * Perfil do cliente piloto, inventário inicial e matriz de fabricantes/versões.
  * Priorização de 3 jornadas: investigar incidente, revisar mudança e executar automação aprovada.
  * Lista de playbooks, políticas de aprovação e casos Batfish iniciais.
  * Avaliação de acessos, rede, credenciais e requisitos de dados.
* Dependências: acesso aos ambientes e participação de um engenheiro do cliente.

Fase 1 — Fundação e inventário unificado (2 semanas)

* Responsáveis: Engenheiro Full-stack / Plataforma e Engenheiro de Automação.
* Entregáveis:
  * Organização, autenticação, RBAC inicial e auditoria básica.
  * Integração Nautobot e catálogo de dispositivos.
  * Integração Oxidized para cobertura, versões e diffs.
  * Painel de saúde de conectores e dados.
* Dependências: APIs funcionais e dados mínimos no Nautobot/Oxidized.

Fase 2 — Diagnóstico e governança de execução (2 semanas)

* Responsáveis: Engenheiro Full-stack / Plataforma e Engenheiro de Automação.
* Entregáveis:
  * Jobs de leitura via Nornir/NAPALM.
  * Catálogo de playbooks AWX, solicitações, aprovação e acompanhamento de execução.
  * Pré/pós-checagens e trilha completa de auditoria.
  * Centro operacional com linha do tempo básica.
* Dependências: playbooks aprovados e conectividade segura aos dispositivos.

Fase 3 — Validação e IA assistida (2 semanas)

* Responsáveis: Engenheiro de Automação e Engenheiro Full-stack / Plataforma.
* Entregáveis:
  * Integração Batfish e casos de teste prioritários.
  * Assistente de IA com recuperação de contexto, evidências e controles de permissão.
  * Resumo de diffs e hipóteses assistidas para incidentes.
* Dependências: snapshots de configuração válidos, documentação e política de uso de IA aprovada.

Fase 4 — Hardening e piloto assistido (3 a 4 semanas)

* Responsáveis: todo o time, com Product Lead coordenando.
* Entregáveis:
  * Testes de segurança, isolamento, carga e falhas de integração.
  * Ajustes de UX com usuários reais e treinamento operacional curto.
  * Acompanhamento dos indicadores de sucesso e correção de falhas prioritárias.
  * Relatório de piloto, decisão de expansão e backlog da próxima versão.
* Dependências: uso recorrente pelo cliente e canal de feedback semanal.

---

## Backlog pós-MVP

* Integração nativa com ferramentas de monitoramento e ITSM priorizadas pelo mercado-alvo.
* Detecção avançada de drift entre intenção, inventário e configuração real.
* Motor de políticas declarativas e compliance por padrão de configuração.
* Ações de remediação semiautônomas com níveis de confiança, guardrails e aprovações adaptativas.
* Base de conhecimento enriquecida por runbooks e resolução histórica de incidentes.
* Topologia visual e análise de impacto mais abrangente.
* Suporte ampliado a cloud networking, SD-WAN, Wi-Fi e appliances de segurança.
* Relatórios executivos multi-tenant, cobrança por ativos e administração para operação MSP.