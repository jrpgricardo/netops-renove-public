# Tasks: Saúde de Conectores e Valor Operacional (1B)

**Spec**: [spec.md](./spec.md) · **Plano**: [plan.md](./plan.md) · **Gerado em**: 2026-08-30

## Convenção de numeração

O 1B começa em **T301**. O 1A.1 ocupa T001–T071 e o 1A.2 ocupa T101–T218; a faixa nova deixa folga
entre os incrementos e garante que nenhum identificador seja compartilhado — o gate de
rastreabilidade reprova colisão.

## Marco único

Um marco só, com sete blocos em ordem de dependência. Testes vêm **antes** da implementação que
verificam, como no 1A.

---

## Bloco 1 — Contratos, decisão e modelo

Nada de código antes disto. Rota publicada sem célula na matriz é rota morta, e a exceção do segredo
precisa estar escrita antes de existir.

- [x] T301 **ADR-0016 — resolução de segredo para verificação de conector** em `docs/adr/0016-resolucao-de-segredo-para-conector.md`: registra a exceção aprovada, os **seis guardas** que a precedem (RBAC, tenant, ambiente, conector, credencial, allowlist de destino), os sete limites (memória apenas; nunca em log, resposta, trilha, fila, banco, arquivo ou métrica; só ao worker por mTLS; descarte imediato no worker; auditoria sanitizada por invocação; nenhuma rota pública; documentação obrigatória), e **por que A e C foram rejeitadas** — devolver o token ao worker reabriria a rota que a ADR-0010 fechou por construção; verificar sem credencial perderia dois dos sete estados — (SR-015, FR-028)
- [x] T302 **Emenda à Constitution** em `.specify/memory/constitution.md`, Princípio I: a exceção nomeada, com o caminho único e a obrigação de auditoria. Emenda aprovada é diferente de violação silenciosa, e a diferença precisa estar no documento que governa — (Constitution: Segurança por Padrão)
- [x] T303 **ADR-0017 — classificação dos estados de conector** em `docs/adr/0017-estados-de-conector.md`: os sete estados de FR-029, a **precedência de TLS sobre tempo limite** (a causa acionável é o certificado), e por que `resposta_invalida` é distinta de `indisponivel` — um serviço que responde errado está de pé, e mandar o operador investigar rede seria mandá-lo para o lugar errado — (FR-029)
- [x] T304 [P] Entidades `connector` e `connector_check` em `specs/001b-saude-conectores/data-model.md`, com as invariantes escritas: par obrigatório, credencial do **mesmo ambiente**, endereço sem credencial embutida, sete estados como domínio fechado — (FR-027, FR-029)
- [x] T305 [P] Ações na matriz de permissão (`packages/contracts/rbac-matrix.md` e a cópia do 1B): `connector.read`, `connector.create`, `connector.update`, `connector.archive` e **`connector.check`**. A de verificação é **separada da de leitura**: disparar consome credencial e alcança a rede do cliente — é ação, não leitura. `connector.create` decide para onde a plataforma abre conexão de saída, mesmo raciocínio que fez `webhook.manage` ser própria — (FR-009, FR-010, FR-027)
- [x] T306 [P] Registrar as ações em `packages/contracts/index.ts` (`ACTIONS` e `MATRIX`), derivadas da matriz — o código copia a matriz, nunca o contrário — (FR-009, FR-010)
- [x] T307 [P] Publicar as rotas em `specs/001b-saude-conectores/contracts/product-api-v1-1b.yaml`: `/api/connectors` (GET, POST, PUT) e `/api/connectors/{id}/check` (POST), com os sete desfechos e a nota de que **nenhum campo transporta valor de segredo** — (FR-027, FR-028)
- [x] T308 [P] Declarar os campos de auditoria em `apps/web/lib/audit/redact.ts` para `connector.create`, `connector.update`, `connector.archive`, `connector.check` e `connector.secret_access`: host e tipo, **nunca** endereço completo (o caminho pode carregar token de rota), nunca corpo, nunca cabeçalho — (FR-030, SR-016)

---

## Bloco 2 — Migração

- [x] T309 `db/migrations/0021_conectores.sql`: `connector` sob RLS pelo par, com `credential_id` referenciando credencial **do mesmo ambiente** — imposto por restrição no banco, não por `where` na aplicação, porque invariante que depende de disciplina de quem escreve a consulta não é invariante; `CHECK` recusando endereço com credencial embutida; `connector_check` com os sete estados em domínio fechado, `duracao_ms`, `erro_sanitizado` e `consecutive_failures`; retenção pela política por tipo do 1A — (FR-027, FR-029, FR-017)

---

## Bloco 3 — Testes primeiro

- [x] T310 [P] **Isolamento** em `apps/web/tests/integration/connector-isolation.spec.ts`: conector de A invisível para B por **identificador direto, listagem, contagem e painel**; A não registra no par de B; A não dispara verificação de conector de B. **Reprovação demonstrada por mutação** — teste de isolamento que passa com a política desligada não testa isolamento — (FR-004, SR-001)
- [x] T311 [P] **Os sete estados** em `apps/web/tests/integration/connector-states.spec.ts`, cada um contra o simulado correspondente e **não** por injeção de erro no código: disponível, indisponível, TLS, falha de autenticação, autorização insuficiente, resposta inválida e tempo limite — (FR-029, SC-014)
- [x] T312 [P] **Precedência e limites** em `apps/worker/tests/test_connector_classify.py`: TLS prevalece sobre tempo limite quando a falha ocorre no handshake; resposta inválida distinta de indisponível; versão incompatível entra como resposta inválida **com a versão observada** no erro sanitizado — (FR-029, ADR-0017)
- [x] T313 [P] **Sanitização na origem** em `apps/worker/tests/test_connector_sanitize.py`: credencial, token, cabeçalho de autenticação, corpo bruto e caminho interno **não deixam o processo Python**. Sanitizar na apresentação protegeria só a tela, deixando o valor em claro em log, retentativa e exportação — (FR-030, SR-016, SC-015)
- [x] T314 [P] **A exceção do segredo** em `apps/web/tests/integration/connector-secret-bridge.spec.ts`: a resolução **falha** se qualquer um dos seis guardas falhar; o valor não aparece em resposta, trilha, log nem métrica; cada invocação gera evento sanitizado; e **nenhum outro módulo importa `secret-bridge.ts`** — verificado por varredura, porque o risco não é o caminho existir, é ele ganhar um segundo chamador — (SR-015, SR-017, SC-017)
- [x] T315 [P] **Três falhas, nem antes nem depois** em `apps/web/tests/integration/connector-alerts.spec.ts`: duas falhas não alertam; a terceira alerta com conector, estado e ação corretiva; a primeira verificação boa zera o contador e encerra o alerta; e a **indisponibilidade da trilha continua alertando na primeira ocorrência** — a regra de três é dos conectores, não do que bloqueia operação crítica — (FR-045, SC-016)
- [x] T316 [P] **Ausência de escrita** em `apps/web/tests/contract/connector-absences.spec.ts`: falha se aparecer qualquer rota de sincronização, importação, leitura de configuração ou disparo de backup. Mesmo padrão do `absences.spec.ts` do 1A — (FR-031, SR-017, SC-018)
- [x] T317 [P] **Simuladores dos sete estados** em `deploy/compose/tests/simuladores/`, em contêiner: um serviço por estado, incluindo certificado expirado, resposta lenta acima de 5 s, corpo inesperado e versão incompatível — (SC-014)

---

## Bloco 4 — Verificação no worker

- [x] T318 Clientes somente-leitura em `apps/worker/netops_worker/connectors/{nautobot,oxidized}.py`: um `GET` de saúde por conector, sem nenhum caminho de escrita. O segredo chega pela requisição mTLS, é usado na conexão e **descartado imediatamente** — nunca em atributo de instância, nunca em log — (FR-028, SR-015)
- [x] T319 Classificação em `apps/worker/netops_worker/connectors/classify.py`: os sete estados, com TLS prevalecendo sobre tempo limite — **depende de T312** — (FR-029)
- [x] T320 Sanitização em `apps/worker/netops_worker/connectors/sanitize.py`, por **lista de permissão**: o que pode sair é declarado; o que não foi declarado é omitido. Esquecer de declarar omite, nunca vaza — **depende de T313** — (FR-030, SR-016)
- [x] T321 Rota de verificação no worker, sob claim com `connector.check`, recebendo destino e segredo e devolvendo **apenas** estado, duração e erro sanitizado — (FR-028, SR-015)

---

## Bloco 5 — Aplicação: registro, exceção e verificação

- [x] T322 `apps/web/lib/connectors/registry.ts`: CRUD com validação de endereço — **recusa credencial embutida na URL**, com o motivo, na gravação — (FR-027)
- [x] T323 **`apps/web/lib/connectors/secret-bridge.ts` — A EXCEÇÃO.** Caminho único de leitura, com os seis guardas antes de resolver, auditoria sanitizada em **toda** invocação, e sem retorno para fora do fluxo de verificação. Documentado em cabeçalho com o texto da ADR-0016 — **depende de T301, T314** — (SR-015)
- [x] T324 `apps/web/lib/connectors/check.ts`: orquestra — valida, resolve pela ponte, chama o worker por mTLS, grava o resultado e o evento na **mesma transação**. Falha ao gravar reverte a verificação: um resultado sem registro não prova que alguém verificou — **depende de T321, T323** — (FR-028, FR-030, FR-047 do 1A)
- [x] T325 Contador de falhas consecutivas e alerta na terceira, reusando `emitirAlerta` — a desduplicação por componente já garante um alerta por conector — **depende de T324** — (FR-045)
- [x] T326 Rotas em `apps/web/app/api/connectors/route.ts` e `[id]/check/route.ts`, sob as permissões da matriz, auditadas — **depende de T306, T322** — (FR-027, FR-028)

---

## Bloco 6 — Painel

- [x] T327 Estender `apps/web/app/(org)/saude/page.tsx` com os conectores ao lado de cofre, worker, banco, trilha e tempo: estado, momento da última verificação e **ação sugerida**, com rótulo textual além da cor — (FR-044)
- [x] T328 [P] Tela de conectores em `apps/web/app/(org)/conectores/page.tsx`: registro, verificação sob demanda e histórico recente, com `axe` — (FR-044, Princípio VII)
- [x] T329 [P] Métricas por conector em `apps/web/lib/observability/metrics.ts`: estado, duração e falhas consecutivas, expostas onde a disponibilidade já é publicada — (FR-046)

---

## Bloco 7 — Gates e demonstração

- [x] T330 [P] Piso de **90%** em `lib/connectors` e `apps/worker/connectors`, em `apps/web/vitest.config.ts` e no `pyproject.toml`, **com demonstração de reprovação** — e dentro de arquivo que os testes importam, pela limitação do provedor v8 que o 1A.2 revelou — (Constitution: Qualidade)
- [x] T331 [P] Atualizar a tabela de gates do `CLAUDE.md` com os pisos novos. Piso declarado sem gate correspondente não é piso — **depende de T330** — (Constitution: Qualidade)
- [x] T332 Roteiro de demonstração em `specs/001b-saude-conectores/quickstart.md`: registrar os dois conectores, endereço com credencial embutida recusado na gravação, os sete estados lado a lado, duas falhas sem alerta e a terceira com, alerta encerrado na verificação boa, um evento por verificação sem segredo, e a rota de sincronização que **não existe** — (SC-013 a SC-018)
- [x] T333 Validação na VM Linux homologada, com Compose real: a verificação atravessa a fronteira mTLS de verdade. Provar fora dela provaria outra coisa — (SC-017)

---

## Critérios de aceite do marco

O incremento **não converge** sem:

1. **Os sete estados produzidos e distinguidos**, cada um contra o simulado correspondente — não por injeção de erro (SC-014).
2. **Zero vazamento** em resposta, trilha, log, métrica e exportação, **provado por mutação**: com a sanitização desligada, o teste reprova (SC-015).
3. **Alerta exatamente na terceira falha**, nunca antes, encerrado na primeira boa (SC-016).
4. **O valor da credencial não aparece** em nada que a aplicação devolva ou registre, e `secret-bridge.ts` **não tem um segundo chamador** (SC-017).
5. **Ausência de escrita verificada por contrato** (SC-018).
6. **Isolamento provado por mutação**: com a política de RLS desligada, os casos de isolamento reprovam.
7. **Tempo limite classificado**: nenhuma verificação fica pendente (SC-013).
8. Pisos de cobertura com reprovação demonstrada.
9. Todos os gates do `CLAUDE.md`, com a suíte de integração e o mTLS ponta a ponta na VM.

## Dependências herdadas

- **T193** do 1A.2 fechada (2026-11-29): ADR-0014 + `.github/workflows/isolation.yml`.
- **B-017** é **bloqueador de promoção e de implantação persistente, não de desenvolvimento**.
- **B-015** entregou o agendador; a verificação periódica está **fora do escopo** deste incremento e
  nenhuma rotina nova entra em `scheduled_job`.

---

## Phase 8: Convergence

Primeira passagem de convergência do 1B, após T301–T333 (2026-08-30).

- [x] T334 **CRITICAL** Decidir e aplicar as duas liberações que o 1B exige na política de isolamento do host — canal interno `web → worker:8443` e egress do worker restrito aos destinos de `CONNECTOR_ALLOWLIST` — em `deploy/host-firewall/netops-isolation.sh`, com teste que reprova se a fronteira alargar além disso. Com a política atual aplicada, as regras `nega-intra` e `sem-egress` bloqueiam o incremento inteiro; T333 passou porque a chain `DOCKER-USER` está vazia na VM. **Mudança material de segurança de rede — exige decisão explícita antes de qualquer alteração** — per `plan: sem dependência de infraestrutura nova` (contradicts)
- [x] T335 **CRITICAL** Reconciliar o texto de FR-028 e SR-015 da spec com a ADR-0016: hoje a spec diz que o worker é "único componente autorizado a resolver o valor de uma credencial", e a decisão aprovada é a oposta. Spec tem precedência acima de ADR, então o documento que governa contradiz a implementação — per FR-028, SR-015 (contradicts)
- [x] T336 Publicar as métricas por conector onde a disponibilidade já é publicada: `metricasDeConectores` não tem chamador nenhum, nem em produção nem em teste. FR-046 exige métricas expostas, e módulo sem consumidor é o padrão que o 1A.2 produziu cinco vezes — per FR-046 (missing)
- [x] T337 [P] Estender a suíte e2e com `/conectores` e a seção de conectores em `/saude`, com `axe` — T328 pede a verificação de acessibilidade e ela não existe — per T328, Princípio VII (missing)
- [x] T338 [P] Trazer `connector_check` para a retenção por tipo: estender o domínio de `retention_policy.scope_kind` (0012) e o expurgo. A spec declara a entidade sujeita à política de retenção do 1A, e hoje a tabela cresce sem limite — per `spec: Key Entities`, FR-017 do 1A (partial)
- [x] T339 [P] Tempo limite padrão **por ambiente**, com o conector sobrepondo: FR-046 pede configuração por ambiente e hoje só existe por conector — per FR-046 (partial)

---

## Phase 9: Convergence

Terceira passagem, após a revisão da entrega de T334–T339 (2026-08-31).

- [x] T340 Reconciliar o caso "adiado por T136" em `deploy/host-firewall/tests/test_isolation.sh`: T136 foi entregue no 1A.2 e o adiamento ficou para trás. O caso — conexão estabelecida sobrevive à remoção e reaplicação da política — passou a rodar de verdade, com handshake TLS depois da reaplicação sobre o socket aberto antes — per `plan: nada de dublê` (contradicts)
- [x] T341 **Mudança material de firewall**: documentar a política em `INPUT` em ADR-0018 e no runbook `isolamento-de-rede.md`, com o alcance medido em vez de deduzido, e registrar em B-019 o que ela deliberadamente NÃO cobre — per `Constitution: paradas obrigatórias` (contradicts)
- [x] T342 Testes de regressão do alcance da regra de `INPUT`: SSH de operador, contêiner de outra bridge, chains do Docker e regra de terceiro — mais a verificação de que toda regra da chain exige `-i netops-edge0` — per ADR-0018 (missing)
