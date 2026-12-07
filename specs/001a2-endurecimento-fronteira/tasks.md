# Tasks: Endurecimento e Fronteira de Execução (1A.2)

**Input**: Design documents from `/specs/001a2-endurecimento-fronteira/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Pré-requisito cumprido**: o 1A.1 convergiu em 2026-08-27 — 71 tarefas, nove gates verdes. Este
incremento **consome sem reconstruir** tudo que ele entrega.

**Tests**: incluídos, e três classes deles só existem aqui porque o 1A.1 não tinha como exercitá-las —
TLS negativo, falha fechada estendida e reenvio sem duplicar. Tenancy, RBAC, auditoria, segredos e
agora **fronteira autenticada** são risco crítico pela Constitution, e exigem unidade, integração e
**caso negativo**. O piso de cobertura está em `plan.md`.

**Rastreabilidade**: cada tarefa cita os requisitos que atende; a tabela **Cobertura de Requisitos** faz
o caminho inverso. As duas direções são verificadas no CI.

## Format: `[ID] [P?] [Story] Descrição — (requisitos)`

`[P]` = paralelizável: arquivo diferente e **sem dependência de tarefa incompleta**.

**Numeração**: começa em T101 para não colidir com as 71 do 1A.1. Identificadores nunca são reusados.

### Revisão de 2026-08-27 — o que a análise mudou

Esta lista foi **renumerada e ampliada** depois do `/speckit.analyze`, que encontrou três bloqueadores
e oito lacunas. Renumerar foi seguro porque **nenhuma tarefa havia sido iniciada**. As mudanças de
fundo, todas aprovadas pelo responsável pelo produto:

- **A verificação de identidade de serviço mudou de lado.** A redação anterior punha o worker
  consultando `service_identity` no PostgreSQL, o que colidia com FR-019. Agora a **aplicação**
  verifica e assina uma claim interna de curta duração; o worker valida apenas a cadeia mTLS e a claim
  (ADR-0010).
- **Registrar a identidade virou tarefa.** Emitir o certificado não bastava: sem linha em
  `service_identity`, a fronteira recusa tudo.
- **Contrato e matriz de permissão vêm antes das rotas.** Cinco rotas estavam planejadas sem célula na
  matriz — rota sem célula é rota morta.
- **`execution_record` saiu do expurgo**; entraram os alertas reconhecidos e resolvidos.
- **A drenagem de alertas pendentes para a trilha passou a existir** como tarefa própria.

### Revisão de 2026-08-27 — incorporação de B-007

O item **B-007** do backlog — `event_id` repetido com conteúdo diferente — foi **trazido para dentro
deste incremento** por decisão do responsável pelo produto, e virou a **Phase 7 (T182–T186)**. Ele
respondia a CHK010, que estava sem tarefa. T101–T181 **não foram renumeradas**: nenhum identificador é
reusado, e a numeração da fase nova apenas continua a sequência. Ver ADR-0013, seção "`event_id`
repetido com conteúdo DIFERENTE".

### Revisão de 2026-08-27 — o worker perde o acesso ao cofre

Decisão do responsável pelo produto na revisão da Subfase 1.1, registrada em **ADR-0010**. O worker
não alcança o OpenBao pela rede, não recebe token nem variável dele, não declara `depends_on: openbao`,
e sua saída na rede interna vai **apenas** para a aplicação em `web:3443`. Os certificados são gerados
**antes** do `docker compose up` e montados em **somente leitura**; a imagem vem de
`deploy/compose/worker.Dockerfile`, versionado.

**Consequência**: o preflight **sai do worker**. Quem verifica existência e política no cofre é a
aplicação, com o cliente sem leitura que o 1A.1 já entrega. **T123, T124 e T137 foram RETIRADAS** — os
identificadores continuam ocupados e não serão reusados. T134 migrou para os testes da aplicação, T140
deixou de depender do worker, T133 passa a exercitar a aplicação, T136 atende saúde e capacidades, e
T130 troca "não expõe leitura" por "não alcança o cofre".

### Revisão de 2026-08-27 — isolamento de rede real (B-009)

A validação da Subfase 1.1 mostrou que **redes separadas do Compose não bloqueiam alcance por IP**: de
dentro do worker, `postgres` e `openbao` não resolvem no DNS, mas a conexão TCP ao endereço **conecta**
(`internal: true` não corrigiu). A afirmação de que a ausência de leitura de segredo valia "por
construção" era **forte demais** — o que existia era ausência de nome e de credencial, não de rota.

Entram **T187–T190** (Phase 8). **T187, T188 e T189 são bloqueadores da Subfase 1.1**, que não converge
sem elas. Docker Desktop e OrbStack ficam **não homologados** para esta garantia até passarem no teste
por IP.

**Complemento de 2026-08-27 (Phase 9)**: a política nftables foi escrita, carrega e falha fechada em
Linux — mas o **bloqueio efetivo por IP nunca foi exercitado**, porque a máquina de desenvolvimento é
justamente o ambiente não homologado. Entram **T191–T193**: provisionar o host Linux de validação,
roteiro de ponta a ponta com limpeza garantida, e o desenho do gate de CI (sem implementá-lo, já que
não há repositório remoto). **T188 só é aceita quando os cinco casos passarem em ambiente homologado.**

**Ativas: 92 tarefas.** Identificadores emitidos: 95 (T101–T195), três retirados.

### Estado em 2026-08-28 — o que está concluído e com qual evidência

**11 tarefas concluídas**: T101–T105 (Setup), T187–T190 (isolamento e lockfile), T191–T192 (ambiente e
roteiro de validação). Todas verificadas em **ambiente homologado** — VM Linux da Renove, Ubuntu com
Docker Engine nativo —, não em Docker Desktop.

| Tarefa | Evidência |
|---|---|
| T101, T102 | `pytest` no contêiner: 2 passed, cobertura 100% com piso de 90%; `ruff` e `mypy --strict` limpos |
| T103 | Duas emissões em ambiente limpo produzem cadeias válidas; `rotate` troca as folhas e preserva a CA |
| T104 | `git check-ignore` nos 7 artefatos de PKI; `gitleaks` sem achados |
| T105 | Quatro serviços de pé; worker em `uid 10001`, `cap_drop: [ALL]`, sem variável de banco e sem variável de cofre |
| T187 | Política aplicada e validada; ordem correta; `br_netfilter` persistente sobreviveu a um reboot real |
| T188 | 12 casos aprovados, 1 adiado (depende de T136); suíte `201 passed (201)`, zero pulados |
| T189 | `ENVIRONMENT.md`, `README.md`, runbooks e matriz de ambientes homologados |
| T190 | `pnpm install --frozen-lockfile` passa em ambiente limpo |
| T191 | VM conferida e documentada; requisitos e acesso de recuperação registrados |
| T192 | `validate-environment.sh` executado **de ponta a ponta**: 9 etapas, `Isolamento PROVADO em ambiente homologado`, limpeza automática devolvendo o host ao estado anterior |

**Acrescentadas em 2026-08-28** — implementadas e validadas na VM Linux homologada, com PostgreSQL
real via Testcontainers:

| Tarefa | Evidência |
|---|---|
| T106 | `tests/integration/worker-harness.spec.ts` — 5 casos: sobe do `worker.Dockerfile` da instalação, uid 10001, PKI efêmera, sem variável de banco nem de cofre |
| T109 | `tests/integration/service-identity-schema.spec.ts` — 9 casos: sem `org_id`, sem RLS, aplicação lê e é recusada nos três verbos de escrita |
| T110 | `tests/integration/org-timezone.spec.ts` — 7 casos: trigger recusa fuso inválido com `fuso_horario_invalido`, aceita IANA, `NOT NULL` efetivo |
| T111 | `tests/integration/audit-event-id.spec.ts` — 8 casos: os três campos andam juntos, índice único parcial, trilha segue somente-adição |
| T112 | `tests/integration/retention-by-kind-schema.spec.ts` — 8 casos: chave `(org_id, scope_kind)`, `execution_record` recusado, RLS intacta após a troca de chave |
| T113 | `tests/integration/alerting-schema.spec.ts` — 13 casos: alerta de escopo de sistema **visível** sob RLS, isolamento entre pares, `error_kind` classificado |
| T114 | `tests/contract/route-permission-parity.spec.ts` — 9 casos, três de **mutação**: rota órfã, célula órfã e rota sem permissão |
| T115 | `packages/contracts/index.ts` e `rbac-matrix.md`; paridade verificada por `rbac-matrix-parity.spec.ts` |
| T116 | `tests/integration/rbac-1a2-denial.spec.ts` — 47 casos; 35 células contra a matriz publicada, negativa registrada e cega, reprovação provada por mutação |
| T117 | `lib/audit/redact.ts`; cobertura verificada em `tests/unit/audit-allowlist-coverage.spec.ts` |
| T118 | `tests/unit/audit-allowlist-coverage.spec.ts` — 17 casos; duas mutações provam a reprovação |
| T119 | `tests/integration/service-identity-admin.spec.ts` (10) e `admin-scripts-psql.spec.ts` (11, com `psql` real) |
| T120 | `lib/identity/verify.ts`, cobertura **100%**; piso de 90% em `lib/identity/**` com reprovação demonstrada por duas mutações |
| T126 | `tests/integration/service-identity.spec.ts` — 13 casos: reconhecida, desconhecida, revogada, impressão divergente, ação não autorizada, sem cache |
| T121 | `lib/identity/{claim,transit}.ts` — commit `45b6723`; 13 casos unitários e 8 de integração contra Transit real, incluindo a prova de que `transit/export/signing-key` é recusado |
| T122 | `netops_worker/identity/claim.py` — commit `45b6723`; 26 casos em `test_claim.py`: `alg` imposto, `kid` desconhecido, expiração com tolerância, audiência, escopo malformado |

**Acrescentadas em 2026-08-29** — US2 (T141–T150) e B-007 (T182–T186), validadas na VM Linux
homologada: PostgreSQL real via Testcontainers para a aplicação, e a imagem de teste do
`worker.Dockerfile` para o worker.

| Tarefa | Evidência |
|---|---|
| T141 | `tests/integration/ingest-scope.spec.ts` — 5 casos: sem verificação → sistema; alegação sem verificação → sistema com divergência anotada; divergência **não** cai no verificado |
| T142 | `tests/integration/fail-closed-extended.spec.ts` — 7 casos: operação crítica **não executa** com a trilha fora; sondagem não deixa resíduo; perda de `INSERT` também fecha |
| T143 | `tests/integration/ingest-idempotency.spec.ts` — 6 casos: reenvio idêntico é duplicata; hash diferente é conflito; `payload_schema_version` diferente **não** gera conflito |
| T144 | `apps/worker/tests/test_queue.py` — 10 casos: ordem preservada, sobrevive a reabertura, falha fechada nos dois limites, alerta aos 80%, nenhum caminho de descarte |
| T145 | `tests/integration/ingest-rejected.spec.ts` (5) e `ingest-integrity-conflict.spec.ts` (10): 401 sem socket, 403 sem permissão, 422 com **nenhum do lote gravado** |
| T146 | `app/api/internal/audit-ingest/route.ts` e `server-mtls.mjs` — escuta interna em `web:3443`, **não publicada no host**; identidade lida do socket TLS, cabeçalho de identidade descartado |
| T147 | `lib/identity/scope-from-identity.ts` — escopo vem da verificação; divergência vai para escopo de sistema com o par alegado como **parâmetro**, nunca como escopo |
| T148 | `netops_worker/ingest/emit.py`, cobertura **100%** — `event_id` UUID v7 **monotônico**, remoção da fila só após 202, `409` não limpa a fila |
| T149 | `netops_worker/ingest/queue.py`, cobertura **99%** — SQLite com `synchronous=FULL`, 10.000 eventos / 100 MB, `FilaCheiaError` no limite |
| T150 | `lib/audit/availability.ts` + `recordSystemAudit` em `lib/audit/writer.ts` — caminho de escopo de sistema (`org_id`/`environment_id` nulos) para eventos que não pertencem a tenant nenhum |
| T182 | `lib/audit/canonical.ts` e `netops_worker/ingest/canonical.py`, ambos **100%** de cobertura; forma canônica calculada **depois** da lista de permissão |
| T183 | `lib/audit/ingest-dedupe.ts` — `classificarLote` genérico devolve o evento completo em `novos`; `respostaAceita` soma `accepted` + `duplicates` |
| T184 | Mesmo módulo e a rota: `409 conflito_integridade` cita `event_id` e os dois hashes, **nunca** o conteúdo divergente (verificado por asserção explícita) |
| T185 | `lib/audit/integrity-conflict.ts` + entradas `audit.integrity_conflict` e `audit.scope_mismatch` em `lib/audit/redact.ts`; `ingest-conflict-fail-closed.spec.ts` cobre a trilha indisponível |
| T186 | `contracts/canonical-vectors.json` alimenta os dois runtimes: `tests/unit/canonical-parity.spec.ts` (3) e `apps/worker/tests/test_canonical_parity.py` (13); a cópia embutida no worker é comparada byte a byte em `worker-contracts.spec.ts` |

**Acrescentadas em 2026-08-29 (tarde)** — B-011 e B-012, por determinação do responsável pelo produto
antes do commit do bloco US2 + B-007. Validadas no **Compose real da VM Linux homologada**, com os
quatro serviços de pé.

| Item | Evidência |
|---|---|
| B-011 | `deploy/compose/tests/test_mtls_e2e.sh` — **12 casos, 0 falhas**: handshake com o certificado da instalação a partir do contêiner worker real; identidade tomada do socket; sem certificado e com CA estranha recusados **no handshake**; certificado da mesma CA sem registro em `service_identity` → `401`; cabeçalho forjado ignorado; `3443` só serve `/api/internal/*` e não é publicada no host; claim válida `200`, adulterada `401`, ausente `401 claim_ausente` |
| B-011 · defeito 1 | Identidade não atravessava do `IncomingMessage` para o `Request` do Next — worker legítimo recebia `401`. Passou a atravessar tíquete de uso único (`lib/identity/mtls-context.ts`) |
| B-011 · defeito 2 | `audit_scope` impedia a gravação de evento em escopo de sistema pelo papel da aplicação (`500`, `new row violates row-level security policy`). **`db/migrations/0015_audit_system_scope.sql`** + `tests/integration/audit-system-scope.spec.ts`, tudo sob `h.app` |
| B-011 · defeito 3 | Forma do DN divergia entre `openssl -nameopt RFC2253` e o Node — o risco anotado em T131, agora **medido**. `lib/identity/dn.mjs` + `tests/unit/dn-rfc2253.spec.ts` |
| B-011 · defeito 4 | `pki/issue.sh` deixava `app.key` com dono do host: a escuta interna morria com `EACCES`. Atribuição de dono virou passo próprio, que roda também quando a folha é preservada |
| B-012 | 18 problemas de `ruff` e **94** de `mypy --strict` corrigidos por anotação real, sem `noqa` novo nem regra afrouxada. `apps/worker/gates.sh` + `pnpm worker:gates`; tabela de gates do `CLAUDE.md` atualizada |
| B-013 | **`db/migrations/0016_audit_escopo_coerente.sql`** — o par de escopo virou invariante do BANCO, não da aplicação: `CHECK ((org_id IS NULL) = (environment_id IS NULL))`, válida para todo papel. A migração verifica antes e recusa aplicar sobre trilha que já tenha meio escopo, porque a trilha não aceita `UPDATE`. `tests/integration/audit-escopo-coerente.spec.ts` — 10 casos, pelos dois papéis. Duas fixtures anteriores corrigidas |
| B-013 · achado | `audit-system-scope.spec.ts` fixava escopo com `app.org_id`/`app.environment_id`; os nomes lidos por `current_org()`/`current_env()` são `app.current_org`/`app.current_env`. Nome errado não dá erro — o escopo fica nulo e o caso passa **por vacuidade**. Dois casos estavam nessa condição |

**Risco carregado para T131/T136 — FECHADO em 2026-08-29 (B-011)**: `subject_dn` é comparado
**literalmente** em `verify.ts`, e duas representações válidas do mesmo DN seriam tratadas como
identidades diferentes. A divergência **existia**: `openssl -nameopt RFC2253` produz
`CN=worker,OU=Servico,O=NetOps`, e o `X509Certificate` do Node produz
`O=NetOps\nOU=Servico\nCN=worker` — ordem invertida e separador diferente. A fronteira recusaria
certificado válido dizendo `identidade_desconhecida`, mandando quem investiga procurar um registro
que existe. A conversão vive em `lib/identity/dn.mjs` e a validação ponta a ponta a exercita com a
PKI da instalação. **A comparação continua literal de propósito**: comparar DN por partes convida a
igualdades frouxas, e fronteira de identidade não é lugar para "quase igual".

**T193 fechada** (2026-11-29): ADR-0014 + workflow self-hosted; repositório remoto existe. Nota: runner
não existem.

**Um caso segue adiado, e não foi substituído**: a preservação de conexão **estabelecida** em
`web:3443` exige o listener mTLS de **T136**. Provar em `web:3000` seria provar outra coisa com o nome
errado.

**Requisitos herdados do 1A.1**: várias tarefas citam requisitos que não estão na spec deste
incremento — `SR-002`, `SR-007`, `SR-008`, `SC-009`, `FR-006`, `FR-009`, `FR-010`, `FR-016` e
`FR-047`. Não é erro: a spec do 1A.2 declara que "todos os requisitos de segurança do 1A.1 permanecem
em vigor". **O verificador de rastreabilidade precisa aceitar requisitos das duas specs**, mais a
origem `Constitution:` para tarefas de infraestrutura de qualidade (T181).

---

## Phase 1: Setup

- [x] T101 Criar o pacote Python do worker em `apps/worker/pyproject.toml`, com Python 3.12, FastAPI e as dependências de teste — **ADR-0010** — (FR-032)
- [x] T102 [P] Configurar lint, tipos e `pytest` do worker em `apps/worker/{ruff.toml,pyproject.toml}`, com o piso de **90% em `apps/worker/{identity,ingest}`** — `preflight` saiu do worker na revisão de 2026-08-27 e não é módulo dele — (Constitution: Qualidade)
- [x] T103 [P] Emitir a autoridade certificadora interna e os certificados de serviço em `deploy/compose/pki/`, com script de emissão e rotação — **ADR-0010** — (FR-032)
- [x] T104 [P] Excluir os artefatos de PKI do versionamento: `deploy/compose/pki/` no `.gitignore` e no `.gitleaks.toml` **por caminho de artefato**, nunca por padrão de segredo — enfraquecer a varredura para sempre em troca de conveniência agora é troca ruim — (SR-008)
- [x] T105 Acrescentar o serviço `worker` ao `deploy/compose/docker-compose.yml`, construído a partir de `deploy/compose/worker.Dockerfile` (versionado, como o `web.Dockerfile` do 1A.1). Monta os certificados emitidos por T103 em **somente leitura**, na aplicação e no worker — a PKI é gerada **antes** do `docker compose up`, nunca dentro do contêiner. **Sem variável de conexão com o banco** (FR-019) e **sem nada do cofre**: nem `depends_on: openbao`, nem `BAO_ADDR`, nem `BAO_TOKEN`, nem qualquer credencial. A saída do worker na rede interna alcança **apenas a aplicação em `web:3443`**. **A segmentação de rede do Compose é defesa PARCIAL**: ela separa o DNS, e a rota por IP permanece — a garantia completa vem de T187 — **depende de T187 para ser aceita** — **ADR-0010** — (FR-032, FR-019, SR-008)
- [x] T106 [P] Configurar Testcontainers para o worker em `apps/web/tests/support/worker.ts`, permitindo subir a fronteira real nos testes de integração — (FR-032)
- [x] T107 [P] Acrescentar ao CI os passos de `pytest apps/worker` e build do worker em `.github/workflows/ci.yml` — (Constitution: Qualidade)

**T108 saiu desta fase** em 2026-08-28, para a US3, junto de T178: o piso de cobertura de `lib/retention`
e `lib/alerting` só pode existir quando os módulos existirem (T161, T164).

---

## Phase 2: Foundational

**Bloqueia todas as histórias.** Nada aqui pertence a uma história só.

### Migrações e modelo

- [x] T109 [P] Migração de `service_identity` em `db/migrations/0009_service_identity.sql`: sem `org_id`, fora da RLS, `SELECT` apenas para o papel da aplicação — **ADR-0010** — (FR-033, SR-005)
- [x] T110 [P] Migração de `organization.timezone` em `db/migrations/0010_org_timezone.sql`: `NOT NULL`, IANA, padrão `America/Sao_Paulo`, validado contra `pg_timezone_names` por **trigger `BEFORE INSERT/UPDATE`** — decidido em 2026-08-28: `CHECK` não aceita subconsulta, e declarar `IMMUTABLE` uma função que lê a lista de fusos do sistema mentiria ao planejador. Recusa com **código próprio** (`fuso_horario_invalido`), nunca como erro interno — **ADR-0012** — (FR-041)
- [x] T111 [P] Migração de `audit_log.event_id`, `payload_hash` e `payload_schema_version` em `db/migrations/0011_audit_event_id.sql`: `event_id` único, nulo permitido, com índice **parcial**; os dois campos de hash **também nulos** para eventos originados na aplicação, que nascem dentro da transação e não têm reenvio nem conflito possível — **ADR-0013** — (FR-021)
- [x] T112 [P] Migração de `retention_policy` por tipo em `db/migrations/0012_retention_by_kind.sql`: remove o `CHECK` de `scope_kind`, chave primária vira `(org_id, scope_kind)`, valores aceitos `audit_event`, `session` e `alert` — **`execution_record` NÃO entra**, a entidade nasce no Incremento 2 — (FR-017, FR-018)
- [x] T113 [P] Migração de `alert`, `webhook_endpoint` e `webhook_delivery` em `db/migrations/0013_alerting.sql`: as duas últimas **sob RLS** pelo par; `alert` aceita escopo nulo para sistema e carrega `audit_pending` e `audit_event_id` — **ADR-0011** — (FR-043)

### Contrato e permissão — antes das rotas

- [x] T114 Teste de contrato **rota ↔ matriz** em `apps/web/tests/contract/route-permission-parity.spec.ts`: toda rota de `contracts/product-api-v1-1a2.yaml` tem célula em `contracts/rbac-matrix-1a2.md`, e toda célula tem rota **em um dos dois contratos** (1A.1 ou 1A.2). Uma rota sem célula é rota morta — o RBAC nega por padrão e a funcionalidade nasce inalcançável — (FR-009, FR-010)
- [x] T115 [P] Registrar as ações novas em `packages/contracts/index.ts` (`ACTIONS` e `MATRIX`) e na matriz publicada `packages/contracts/rbac-matrix.md` — **correção de caminho em 2026-08-28**: o `apps/web/lib/rbac/actions.ts` do planejamento **nunca existiu**; as ações vivem no pacote de contratos, e `lib/rbac/engine.ts` importa de lá. Derivadas da matriz: `preflight.run`, `retention.update`, `alert.read`, `alert.acknowledge`, `alert.resolve`, `webhook.manage` — **`webhook.manage` é própria, e não `org.update`**: apontar para onde a plataforma inicia conexão de saída é risco distinto de editar a organização — (FR-009, FR-010)
- [x] T116 [P] Caso negativo de RBAC das ações novas em `apps/web/tests/integration/rbac-1a2-denial.spec.ts`: cada célula `—` da matriz produz negativa **registrada** e resposta cega — (FR-009, SR-011, SR-012)

### Lista de permissão da auditoria

- [x] T117 [P] Declarar os campos auditáveis de cada ação nova em `apps/web/lib/audit/redact.ts` (`ALLOWED_FIELDS` — o caminho `allowlist.ts` do planejamento não existe). **Completada em 2026-08-28.** Parte dela foi antecipada por T115: T115 não convergia sem ela, porque o gate de ausências exige que toda ação com efeito declare campos antes de existir — registrar a ação sem declarar faria a trilha gravar evento sem parâmetro, que é o modo de falha correto e silencioso. Foram declaradas apenas as seis ações que T115 registrou: `preflight.run`, `retention.update`, `alert.acknowledge`, `alert.resolve`, `webhook.manage` e `audit.ingest` (`alert.read` é leitura e não é auditada, como as demais do 1A.1). As **três ações do worker** foram declaradas agora, e não são permissões de RBAC — seguem o padrão de `auth.login` e `authz.denied`, auditáveis sem serem concedíveis a perfil. **`org.update` não precisou de entrada nova**: a forma campo/de/para já cobre a alteração de fuso (`field='timezone'`), e uma ação por atributo faria a lista crescer sem acrescentar garantia. Escopo original: `preflight.run`, `retention.update`, `alert.*`, `webhook.*`, `org.update` para fuso, e as ações do worker (`worker.identity_rejected`, `worker.scope_mismatch`, `worker.queue_saturated`) — (FR-016)
- [x] T118 [P] Teste de **cobertura da lista de permissão** em `apps/web/tests/unit/audit-allowlist-coverage.spec.ts`: toda ação auditável do 1A.2 tem declaração; campo não declarado nunca chega à trilha. **Texto corrigido em 2026-08-28 para refletir o comportamento implementado**: ação sem declaração **não grava evento sem parâmetros** — `redact()` levanta `UndeclaredActionError`, o que dentro de `auditedOperation` **reverte a transação e impede a operação**. É mais estrito que gravar evento mudo, e é o desenho que o 1A.1 já entregava; a redação anterior descrevia um comportamento que o código nunca teve. A regra falha fechada nos dois casos — o que muda é que aqui a operação também não acontece — (FR-016)

### Identidade de serviço e claim interna

- [x] T119 Script administrativo de identidades de serviço em `db/admin/service_identity.sql` e `deploy/compose/maintenance/service-identity.sh`: **registrar, revogar e listar**, sob papel dono, fora da interface da aplicação. Emitir o certificado não basta — sem linha na tabela, a fronteira recusa tudo, corretamente e sem que ninguém entenda por quê — **ADR-0010** — (FR-033)
- [x] T120 Verificação de identidade de serviço em `apps/web/lib/identity/verify.ts`: **na aplicação**, contra `service_identity` — `subject_dn`, `fingerprint_sha256`, `status` e `authorized_actions`. O worker não faz isso: a tabela vive no PostgreSQL, e FR-019 o proíbe de acessá-lo — **ADR-0010** — (FR-033, SR-005, FR-019)
- [x] T121 Emissão da claim interna em `apps/web/lib/identity/claim.ts`: assinada, de curta duração, com identidade verificada, ações permitidas, `correlation_id` e escopo **quando verificável**. Chave de assinatura no cofre, rotacionada, **nunca lida para inspeção** — **ADR-0010** — (FR-033, SR-008)
- [x] T122 Validação da claim no worker em `apps/worker/netops_worker/identity/claim.py`: **assinatura, expiração e audiência**, antes de qualquer trabalho — **ADR-0010** — (FR-033)
- [-] T123 **RETIRADA em 2026-08-27** — cliente do cofre no worker. O worker deixou de alcançar o cofre pela rede, então não há cliente a escrever. O identificador **não é reusado**. A garantia que esta tarefa daria por configuração (cliente sem função de leitura) passa a valer por construção: não há rota. — **ADR-0010, revisão de isolamento**
- [-] T124 **RETIRADA em 2026-08-27** — política `netops-worker.hcl`. Uma política de mínimo privilégio para um token que o worker não recebe mais é cerimônia sobre um vazio. A ausência de `read` deixa de ser garantida por política e passa a ser garantida por ausência de rota. — **ADR-0010, revisão de isolamento**
- [x] T125 Tolerância de relógio de **±60 s** em `apps/worker/netops_worker/identity/clock.py` e no lado da aplicação, com a deriva exposta como estado próprio — **ADR-0012** — (FR-034)

### Testes fundacionais

- [x] T126 [P] Teste da verificação de identidade em `apps/web/tests/integration/service-identity.spec.ts`: reconhecida, desconhecida, revogada, sem autorização para a ação — (FR-033, SR-005)
- [x] T127 [P] Teste da claim no worker em `apps/worker/tests/test_claim.py`: assinatura inválida, expirada e audiência errada são recusadas; **e o corpo alegando `org_id` ou permissão é ignorado** — a claim é a única fonte de escopo do lado do worker, e aceitar o corpo tornaria a fronteira decorativa. **Fechada em 2026-08-29, depois de T136**: as três recusas estão em `test_claim.py`, e o caso do **corpo ignorado** foi exercitado contra o servidor mTLS real em `test_server_mtls.py` — query alegando `org_id`, `actions` e `role` é ignorada, e a autorização vem da claim — (FR-033, SR-005)
- [x] T128 [P] Teste de **ausência de banco no worker** em `apps/worker/tests/test_no_db_access.py`: o pacote não declara nem importa driver de PostgreSQL, hoje nem depois — (FR-019)
- [x] T129 [P] Teste de contrato dos dois contratos de fronteira em `apps/web/tests/contract/worker-contracts.spec.ts`: `probe-v2` (2.0.0) e `audit-ingest-v1` (1.2.0) não declaram campo de segredo em nenhuma direção. **`probe-v1` fica de fora do gate por ser legado depreciado** — nenhuma implementação do 1A.2 o usa, e testá-lo daria a impressão de que ele ainda vale — (SR-007, SR-008)
- [x] T130 [P] Teste de **ausência de cofre no worker** em `apps/worker/tests/test_no_secret_read.py`: o pacote não declara nem importa cliente de cofre, e o contêiner não recebe `BAO_ADDR`, `BAO_TOKEN` nem qualquer credencial. A propriedade deixou de ser “não expõe leitura” e passou a ser “não alcança o cofre” — mais forte, porque não há o que afrouxar depois — (SR-008)

---

## Phase 3: User Story 1 — Fronteira autenticada e preflight (P1)

**Meta**: aplicação e worker passam a existir como dois processos que falam por canal autenticado nos
dois sentidos. O worker confirma que **poderia** agir, sem ler valor e sem tocar em equipamento.

**Teste independente**: chamar o worker sem certificado, com certificado de outra autoridade e com
certificado expirado; confirmar recusa sem execução em cada caso; e confirmar, na trilha do **cofre**,
que o preflight não gerou leitura de valor.

### Testes primeiro

- [x] T131 [P] [US1] **TLS negativo** em `apps/web/tests/integration/mtls-negative.spec.ts`: sem certificado, de outra CA, expirado e revogado — cada um com desfecho próprio, nenhum como indisponibilidade. **Carrega o risco aberto por T120**: confirmar que o `subject_dn` que a camada TLS entrega casa com o que `service_identity` guarda — o script de T119 extrai com `-nameopt RFC2253`, e se as duas fontes divergirem a fronteira recusa certificado válido — (FR-032, FR-034, SC-007)
- [x] T132 [P] [US1] Teste de autorização por claim em `apps/worker/tests/test_server_mtls.py` — **correção de caminho em 2026-08-30 (T217)**: o `test_claim_authz.py` do planejamento **nunca existiu**; os casos vivem no arquivo do servidor mTLS, junto do canal que eles atravessam, e separá-los criaria uma segunda montagem do mesmo servidor só para exercitar a claim. Verificam que a identidade cuja claim não traz a ação é recusada **sem execução** e registrada. Vale para o que o worker de fato atende — saúde e capacidades —, já que o preflight saiu dele em 2026-08-27 — (FR-033)
- [x] T133 [P] [US1] **Ausência de leitura no preflight** em `apps/web/tests/integration/preflight-outcomes.spec.ts` — **correção de caminho em 2026-08-30 (T217)**: o `preflight-no-read.spec.ts` do planejamento **nunca existiu**; a ausência de leitura é verificada no mesmo arquivo dos quatro desfechos, contra o mesmo cofre já de pé. O caso é `T133 · NENHUMA leitura de valor na trilha do COFRE (SC-009)`. Ele exercita o ciclo **na aplicação**, que é quem consulta o cofre desde a revisão de 2026-08-27, e verifica **zero leituras de valor na trilha do cofre**, distinguindo tentativa negada de leitura efetiva — (FR-035, SR-008, SC-009)
- [x] T134 [P] [US1] Teste dos quatro desfechos do preflight em `apps/web/tests/integration/preflight-outcomes.spec.ts` — **migrado do worker para a aplicação** em 2026-08-27: apto, referência inexistente, política negou, cofre indisponível, cada um distinto dos demais — (FR-035)
- [x] T135 [P] [US1] Teste de deriva de relógio em `apps/web/tests/integration/clock-drift.spec.ts`: deriva além de ±60 s vira estado de **tempo/NTP**, distinto de falha de certificado — **ADR-0012** — (FR-034)

### Implementação

- [x] T136 [US1] Servidor mTLS do worker em `apps/worker/netops_worker/server.py`: aceita apenas certificado da CA interna e exige a claim válida; encerra o canal em qualquer outro caso. Com o preflight fora do worker, o servidor atende **saúde e capacidades** — a fronteira de entrada continua existindo e continua sendo testada, porque é por ela que o painel enxerga o worker (FR-039). **Fecha o caso adiado de T188**: só com o listener mTLS em `web:3443` é possível provar que uma conexão **estabelecida** sobrevive à reaplicação da política de isolamento. **Fecha também o risco de normalização de `subject_dn`** aberto por T120 e o caso pendente de **T127** — o corpo alegando `org_id` ou permissão só pode ser provado ignorado quando existir endpoint sob mTLS real: com o canal de pé, o DN apresentado e o registrado passam a ser comparáveis de fato — **depende de T103, T122** — (FR-032, SR-008)
- [-] T137 **RETIRADA em 2026-08-27** — preflight no worker. A verificação de existência e política passa a acontecer **na aplicação** (T140), que já tem cliente de cofre sem leitura desde o 1A.1. Manter um preflight no worker exigiria uma rota interna nova só para ele consultar o cofre por procuração — mais peças para chegar ao mesmo desfecho. — **ADR-0010, revisão de isolamento**
- [x] T138 [P] [US1] Classificação de falha de TLS e certificado em `apps/web/lib/identity/tls-error.ts`: estado próprio, mensagem que identifica o certificado e a ação corretiva — **nunca** apresentada como indisponibilidade — (FR-034, SC-007)
- [x] T139 [P] [US1] Alerta de vencimento de certificado em `apps/web/lib/identity/cert-expiry.ts`: **30 dias** e crítico a **7 dias** — (FR-034)
- [x] T140 [US1] Rota de preflight em `apps/web/app/api/preflight/route.ts`, sob `preflight.run`: verifica a identidade e **resolve o preflight na própria aplicação**, com o cliente de cofre sem leitura do 1A.1 (`lib/vault/client.ts`), traduzindo os quatro desfechos. **Não chama o worker** — a revisão de 2026-08-27 tirou o preflight de lá — **depende de T115, T120** — (FR-035, SR-008)

**Checkpoint**: existe uma fronteira que recusa quem não deveria passar, e a recusa diz **por quê**.

---

## Phase 4: User Story 2 — Ingestão de auditoria e falha fechada estendida (P2)

**Meta**: as recusas que acontecem dentro do worker chegam à trilha, com o escopo derivado da
identidade verificada. Quando a trilha não pode persistir, operações críticas param — inclusive as que
não compartilham transação com ela.

**Teste independente**: provocar recusa por canal não autenticado, por identidade desconhecida e por
escopo divergente, confirmando que as três chegam com o escopo correto; e derrubar a trilha para
confirmar que operações críticas são recusadas.

### Testes primeiro

- [x] T141 [P] [US2] **Escopo do evento ingerido** em `apps/web/tests/integration/ingest-scope.spec.ts`: não verificável → escopo de sistema; verificado → escopo verificado; **divergente → escopo de sistema com a divergência anotada** — (FR-020, SR-005, SC-006)
- [x] T142 [P] [US2] **Falha fechada estendida** em `apps/web/tests/integration/fail-closed-extended.spec.ts`: com a trilha indisponível, operação crítica que **não** compartilha transação com ela é recusada — (FR-021, SR-006)
- [x] T143 [P] [US2] **Reenvio sem duplicar** em `apps/web/tests/integration/ingest-idempotency.spec.ts`, cobrindo o caso difícil: a ingestão **grava e a resposta se perde**; o reenvio devolve `202` com `duplicates`, nunca `409` — **ADR-0013** — (FR-021)
- [x] T144 [P] [US2] Teste da fila local em `apps/worker/tests/test_queue.py`: retém quando a ingestão está fora, sobrevive a reinício, e ao atingir o limite **recusa trabalho novo** sem descartar nada — **ADR-0010** — (FR-021)
- [x] T145 [P] [US2] Caso negativo de ingestão em `apps/web/tests/integration/ingest-rejected.spec.ts`: sem certificado → 401; identidade não autorizada → 403; evento malformado → 422 **e nenhum do lote é gravado** — (FR-019, SR-005)

### Implementação

- [x] T146 [US2] Endpoint de ingestão em `apps/web/app/api/internal/audit-ingest/route.ts`, sob mTLS, com a identidade verificada **pela aplicação** contra `service_identity`, somente-adição — **depende de T120** — (FR-019, SR-005)
- [x] T147 [US2] Derivação de escopo em `apps/web/lib/identity/scope-from-identity.ts`: o escopo vem da **verificação**; alegado só é gravado se coincidir; divergência é anotada — **depende de T146** — (FR-020, SR-005)
- [x] T148 [P] [US2] Emissão de evento no worker em `apps/worker/netops_worker/ingest/emit.py`, com `event_id` UUID v7 gerado **no momento em que o evento ocorre** — **ADR-0013** — (FR-019, FR-021)
- [x] T149 [US2] Fila local durável em `apps/worker/netops_worker/ingest/queue.py`: limite de **10.000 eventos ou 100 MB**, falha fechada ao atingir, alerta aos 80%, **nunca descarte silencioso** — **ADR-0010** — (FR-021)
- [x] T150 [US2] Falha fechada estendida em `apps/web/lib/audit/availability.ts`: operações críticas param quando a trilha não pode persistir, mesmo sem transação compartilhada — **depende de T142** — (FR-021, SR-006)

**Checkpoint**: a recusa que mais importa — identidade forjada — deixa registro, e nada crítico
acontece sem que possa deixar.

---

## Phase 5: User Story 3 — Sondagem, alerta e retenção completa (P3)

**Meta**: a plataforma sabe se consegue escrever na trilha, alerta na primeira ocorrência confirmada
apontando um runbook, e a retenção deixa de ser um prazo único.

**Teste independente**: pôr o banco em somente-leitura e revogar a permissão de escrita, confirmando
que a sondagem detecta os dois embora a conexão responda; configurar sobrescrita de retenção com prazo
menor que o padrão e confirmar que prevalece o mais longo.

### Testes primeiro

- [x] T151 [P] [US3] **Retenção nunca encurta** em `apps/web/tests/integration/retention-by-kind.spec.ts`: sobrescrita maior prevalece; **menor não reduz** — (FR-017, SR-009, SC-011)
- [x] T152 [P] [US3] Expurgo por tipo em `apps/web/tests/integration/retention-purge.spec.ts`: sessões encerradas e **alertas reconhecidos ou resolvidos** vencidos são descartados pela política do **seu** tipo, com resultado na trilha; **alerta aberto nunca vence**; interrupção no meio registra o que saiu; `execution_record` é **recusado** como tipo — (FR-018, SC-011)
- [x] T153 [P] [US3] **Bloquear é imediato, alertar é confirmado** em `apps/web/tests/integration/probe-transient.spec.ts`: a primeira falha bloqueia na hora; o alerta só sai se a repetição em ~2 s confirmar — **ADR-0012** — (FR-042, FR-043, SR-006)
- [x] T154 [P] [US3] Entrega de webhook em `apps/web/tests/integration/webhook-delivery.spec.ts`: backoff, timeout, estado consultável, desistência após o teto — **e o alerta permanece no painel** — **ADR-0011** — (FR-043)
- [x] T155 [P] [US3] **Isolamento de alerta** em `apps/web/tests/integration/alert-isolation.spec.ts`: alerta da organização A não alcança o endpoint de B; alerta de escopo de sistema não sai por webhook de tenant nenhum — **ADR-0011** — (FR-043, SR-005)
- [x] T156 [P] [US3] Sanitização do payload em `apps/web/tests/unit/webhook-payload.spec.ts`: metadado de alerta apenas; campo não declarado não é enviado; `error_kind` é categoria, nunca mensagem crua — **ADR-0011** — (FR-043, SR-002)
- [x] T157 [P] [US3] Janela de disponibilidade em `apps/web/tests/unit/availability-window.spec.ts`: 8x5 no fuso da organização, manutenção declarada **antes** é excluída, fora da janela não conta mas **aparece** no histórico — **ADR-0012** — (FR-038, FR-041, SC-012)
- [x] T158 [P] [US3] **Drenagem de alertas pendentes** em `apps/web/tests/integration/alert-drain.spec.ts`: alertas emitidos com a trilha fora chegam a ela quando volta, **uma vez cada** pelo mesmo `event_id`; drenar duas vezes não duplica; e a consulta **evidencia a lacuna temporal** — uma trilha sem buraco aparente, mas com buraco real, é pior que uma lacuna visível — **ADR-0013** — (FR-021, FR-043)
- [x] T159 [P] [US3] **Transição de alerta auditada** em `apps/web/tests/integration/alert-transition.spec.ts`: reconhecer e resolver gravam auditoria na **mesma transação** — falha ao gravar reverte a transição, porque um reconhecimento sem registro não prova que alguém viu — (FR-043, FR-047)

### Implementação

- [x] T160 [US3] Confirmação da sondagem em `apps/web/lib/health/probe.ts`: bloqueio imediato na primeira falha, alerta após repetição em ~2 s — estende o que o 1A.1 entregou — **ADR-0012** — (FR-042, FR-043)
- [x] T161 [P] [US3] Retenção por tipo em `apps/web/lib/retention/policy.ts`: prevalece o prazo **mais longo**, como invariante testada e não disciplina de quem consulta — **depende de T112** — (FR-017, SR-009)
- [x] T162 [P] [US3] Expurgo por tipo em `db/maintenance/purge_by_kind.sql`, sob papel dono, cobrindo `session` e `alert`, com resultado na trilha — (FR-018, SC-011)
- [x] T163 [US3] Escrita da política por tipo em `apps/web/app/api/retention-policies/route.ts`, sob `retention.update`, aceitando `scope_kind` e **recusando `execution_record`** com código próprio — **depende de T115, T161** — (FR-017)
- [x] T164 [P] [US3] Emissão de alerta em `apps/web/lib/alerting/emit.ts`: tabela própria, **não depende da trilha** — se ela está fora, gravar o alerta nela seria circular. Gera o `event_id` UUID v7 **no momento em que o alerta ocorre**, não no da drenagem — **ADR-0011, ADR-0013** — (FR-043)
- [x] T165 [US3] Drenagem idempotente em `apps/web/lib/alerting/drain.ts`: leva os alertas `audit_pending` à trilha quando ela volta, na **mesma transação** que limpa a marca, guardando o intervalo em que a trilha esteve fora — **depende de T164** — (FR-021, FR-043, FR-047)
- [x] T166 [US3] Entrega por webhook em `apps/web/lib/alerting/webhook.ts`: allowlist da instalação, HTTPS obrigatório, 5 tentativas com backoff exponencial, timeout de 5 s, assinatura por `secret_ref` do cofre — **ADR-0011** — (FR-043)
- [x] T167 [P] [US3] Janela e cálculo de disponibilidade em `apps/web/lib/observability/availability.ts`: janela como **parâmetro**, métricas guardam a janela e o fuso vigentes na medição — **ADR-0012** — (FR-038, FR-041, SC-012)
- [x] T168 [P] [US3] Métricas com limiares por ambiente em `apps/web/lib/observability/metrics.ts`: p95 da API interna **excluindo dependência indisponível**, disponibilidade do plano de controle e da trilha — (FR-038, SC-008)
- [x] T169 [US3] Saúde dos quatro componentes em `apps/web/app/api/health/components/route.ts` e `app/(org)/saude/page.tsx`: cofre, worker, banco e trilha, mais o estado de **tempo/NTP** — **depende de T125** — (FR-039)
- [x] T170 [US3] Rotas de alerta em `apps/web/app/api/alerts/route.ts`, `alerts/[id]/acknowledge/route.ts` e `alerts/[id]/resolve/route.ts`, sob `alert.read`, `alert.acknowledge` e `alert.resolve`, com auditoria transacional e a **lacuna temporal visível** na listagem — **depende de T115, T165** — (FR-043, FR-047)
- [x] T171 [P] [US3] Tela de alertas em `apps/web/app/(org)/alertas/page.tsx`, com estado de entrega consultável, marca de lacuna e rótulo textual além da cor — (FR-043)
- [x] T172 [P] [US3] Rotas de endpoint de webhook em `apps/web/app/api/webhooks/route.ts`, sob **`webhook.manage`**, com validação contra a allowlist — **depende de T115** — **ADR-0011** — (FR-043)
- [x] T108 [P] [US3] Estender o gate de cobertura em `apps/web/vitest.config.ts` para exigir **90%** em `lib/retention` e `lib/alerting`. **Movida do Setup para cá em 2026-08-28**: os dois diretórios só nascem em T161 e T164, e um limiar apontando para caminho inexistente ou é ignorado em silêncio — piso que não é piso — ou reprova o gate com 0% de um diretório vazio, deixando o CI cronicamente vermelho até a US3. CI vermelho por semanas ensina a ignorar CI. Nada de módulo de fachada só para satisfazer o limiar. O piso é aceito com **demonstração de reprovação**, não por leitura da configuração — **depende de T161, T164** — (Constitution: Qualidade)
- [x] T178 [P] [US3] Atualizar a tabela de gates do `CLAUDE.md` para declarar o piso de **90% em `lib/retention` e `lib/alerting`**, além dos módulos do 1A.1 e dos do worker. **Movida do Polish para cá junto de T108**, e por causa dela: declarar o piso sem o gate correspondente recria exatamente a assimetria que o próprio texto de T108 condena. As duas andam juntas ou nenhuma anda — **depende de T108** — (Constitution: Qualidade)

**Checkpoint**: a plataforma sabe quando não consegue registrar, avisa quem precisa saber, e a
retenção cobre o que o 1A.1 deixou de fora.

### Evidências da US3 — 2026-08-29

Validadas na VM Linux homologada: PostgreSQL e OpenBao reais via Testcontainers, `psql` real para os
scripts administrativos, e a instalação de pé no Compose.

| Tarefa | Evidência |
|---|---|
| T151 | `tests/integration/retention-by-kind.spec.ts` — 10 casos: sobrescrita maior prevalece; **menor não é gravada**, porque gravar e "escolher o maior na leitura" deixaria no banco um número que não vale; empate resolve pela origem mais específica |
| T152 | `tests/integration/retention-purge.spec.ts` — 11 casos com `psql` REAL: sessão viva fica, alerta **aberto nunca vence**, alerta com auditoria pendente não sai, `execution_record` e `audit_event` recusados, organização vizinha intocada |
| T153 | `tests/integration/probe-transient.spec.ts` — 10 casos: o bloqueio não espera confirmação (medido: recusa em menos que `CONFIRMACAO_MS`); falha isolada não alerta; `desconhecido` e `degradado` não confirmam; componente que oscila gera UM alerta |
| T154 | `tests/integration/webhook-delivery.spec.ts` — 12 casos: backoff 1/2/4/8/16 s, timeout distinguido de rede, teto de tentativas, **desistir não apaga o alerta**, sem assinatura não envia |
| T155 | `tests/integration/alert-isolation.spec.ts` — 8 casos: alerta de A não alcança endpoint de B; **alerta de sistema não sai por webhook nenhum**; A não vê nem grava no par de B |
| T156 | `tests/unit/webhook-payload.spec.ts` — 19 casos: campo não declarado não é enviado; `error_kind` é categoria; allowlist recusa `http`, host fora da lista, sufixo por `includes` e **lista vazia** |
| T157 | `tests/unit/availability-window.spec.ts` — 15 casos: 8x5 no fuso da organização, horário de verão por IANA, manutenção declarada **antes** exclui e declarada depois não, fora da janela não conta mas aparece |
| T158 | `tests/integration/alert-drain.spec.ts` — 10 casos: drena uma vez, `occurred_at` é o da ocorrência, `gap_from`/`gap_to`/`gap_seconds` explícitos, queda no meio não deixa alerta sem evento nem evento sem marca |
| T159 | `tests/integration/alert-transition.spec.ts` — 10 casos: transição auditada na mesma transação; **com a trilha impedida, a transição não acontece**; repetir não gera segundo registro; alerta alheio devolve 404 |
| T160 | `lib/health/probe.ts` — `confirmarFalha` separa bloqueio (imediato) de alerta (confirmado em ~2 s); a confirmação roda fora do ciclo para não atrasar a sondagem |
| T161 | `lib/retention/policy.ts`, cobertura **97%** — `prevalece` é a única linha que define o sentido de "prevalece", e o teste a guarda |
| T162 | `db/maintenance/purge_by_kind.sql` — sob papel dono, evento **antes** da remoção na mesma transação, registro do expurgo com `retention_until` infinito |
| T163 | `app/api/retention-policies/route.ts` sob `retention.update`; `tests/integration/retention-route.spec.ts` — 10 casos, incluindo a **tentativa de encurtar auditada mesmo sem gravar** |
| T164 | `lib/alerting/emit.ts` — tabela própria (não depende da trilha), `event_id` UUID v7 gerado na ocorrência, desduplicação por componente enquanto `aberto` |
| T165 | `lib/alerting/drain.ts` — idempotente pelo mesmo `event_id`, com `on conflict` respeitando o índice **parcial** de 0011 |
| T166 | `lib/alerting/{webhook,signer,allowlist,payload}.ts` + `tests/integration/webhook-signature.spec.ts` — 9 casos contra **OpenBao real**: a chave não sai do cofre, a exportação é recusada nem com token root, e a política nega configurar a chave |
| T167 | `lib/observability/availability.ts` — janela como **parâmetro**; o resultado carrega a janela e o fuso vigentes na medição |
| T168 | `lib/observability/metrics.ts` + `tests/integration/metrics-thresholds.spec.ts` — 12 casos: p95 **exclui** amostras colhidas durante a indisponibilidade; latência não vira indisponibilidade; limiares por tipo de ambiente |
| T169 | `app/api/health/components/route.ts` e `app/(org)/saude/page.tsx` — cofre, worker, banco, trilha e **tempo/NTP**; componente não configurado fica fora do agregado e aparece na própria linha |
| T170 | `app/api/alerts/route.ts` e as duas rotas de transição, com a **lacuna temporal visível** na listagem |
| T171 | `app/(org)/alertas/page.tsx` — estado de entrega, marca de lacuna e rótulo textual além da cor |
| T172 | `app/api/webhooks/route.ts` sob `webhook.manage`, com validação contra a allowlist da instalação |
| T108 | `apps/web/vitest.config.ts` — piso de 90% em `lib/retention` e `lib/alerting`, aceito com **demonstração de reprovação** (ver abaixo), não por leitura da configuração |
| T178 | Tabela de gates do `CLAUDE.md` atualizada junto de T108 — declarar o piso sem o gate recriaria a assimetria que o próprio texto de T108 condena |

**Demonstração de reprovação do piso (T108)**, feita na VM e depois desfeita:

| Módulo | Mutação | Resultado |
|---|---|---|
| `lib/retention` | arquivo novo de 12 linhas sem teste | `82.27%` — `ERROR: Coverage for lines (82.27%) does not meet "lib/retention/**" threshold (90%)` |
| `lib/alerting` | 240 linhas sem teste acrescentadas a `allowlist.ts` | `69.44%` — `ERROR: ... does not meet "lib/alerting/**" threshold (90%)` |

Vale registrar o que a primeira tentativa de mutação ensinou: um **arquivo novo** que teste nenhum
importa **não é contado** pelo provedor v8 nesta configuração — a mutação em `lib/alerting` só
reprovou depois de ser posta dentro de um arquivo que os testes já importam. O piso mede o que os
testes alcançam, não o que existe no diretório; é limitação conhecida da coleta, não do limiar.

**Decisão de segurança tomada com aprovação explícita (2026-08-29)**: a assinatura do webhook é feita
**pelo cofre**, com uma chave HMAC por destino (`transit/hmac/netops-webhook-*`). A ADR-0011 pede
"segredo por endpoint guardado no cofre"; a Constitution proíbe caminho de leitura de valor de
segredo. As duas só são verdadeiras ao mesmo tempo se quem assina for o Transit. Entraram três linhas
na política `netops-app.hcl` e o script `deploy/compose/openbao/webhook-key.sh`.

**Fora do escopo desta entrega, por não constarem do modelo de dados aprovado**: a janela de
manutenção é **parâmetro** de `calcularDisponibilidade`, e não entidade persistida — `data-model.md`
não declara `maintenance_window`. Persistir manutenções aprovadas exige entidade nova, e isso é
decisão de modelo de dados (ver backlog).

---

## Phase 11: B-014 e B-015 — janela de manutenção e agendador

**Origem**: lacunas registradas ao entregar a US3, com o desenho decidido pelo responsável pelo
produto em 2026-08-29 e as permissões separadas em 2026-08-30. Numeração continua em **T196**;
nenhum identificador é reusado.

### Contratos e modelo

- [x] T196 `data-model.md`: entidades `maintenance_window` e `scheduled_job`, com as invariantes escritas — (FR-041, FR-043, SC-012)
- [x] T197 **ADR-0015** — agendamento por lease no PostgreSQL; registra por que não advisory lock, não disparo externo e não Redis (ADR-0006) — **ADR-0015** — (FR-021, FR-043)
- [x] T198 Matriz de permissão: `maintenance.read` e `maintenance.declare`, **separadas** — (FR-009, FR-010, FR-041)
- [x] T199 Contrato: `/api/maintenance-windows` (GET, POST, DELETE) — (FR-041, SC-012)
- [x] T200 `packages/contracts/index.ts`: as duas ações, com os perfis — (FR-009, FR-010)

### Migração

- [x] T201 `db/migrations/0017_maintenance_e_scheduler.sql` — (FR-041, FR-043, SC-012)

### B-014 — janelas

- [x] T202 `tests/integration/maintenance-isolation.spec.ts` — escrito **antes** da implementação — (FR-004, SR-001, SR-005)
- [x] T203 `tests/integration/maintenance-window.spec.ts` — (FR-041, FR-047, SC-012)
- [x] T204 `lib/observability/maintenance.ts` — (FR-038, FR-041, SC-012)
- [x] T205 `app/api/maintenance-windows/route.ts` — (FR-041, FR-047)
- [x] T206 `relatorioDoPeriodo` ligado à consulta, com a exclusão **visível** no relatório — (FR-038, FR-041, SC-012)

### B-015 — agendador

- [x] T207 `tests/integration/scheduler-lease.spec.ts` — duas e dez conexões **simultâneas** — (FR-021, FR-043)
- [x] T208 `tests/integration/scheduler-crash.spec.ts` — lease vencido, queda no meio, duas instâncias — (FR-021, FR-043, FR-047)
- [x] T209 `lib/scheduler/lease.ts` — **ADR-0015** — (FR-021, FR-043)
- [x] T210 `lib/scheduler/runner.ts` — **ADR-0015** — (FR-021, FR-043)
- [x] T211 `apps/web/instrumentation.ts` — partida do laço **e da sondagem de saúde** — (FR-021, FR-039, FR-043)

### Evidências — 2026-08-30

| Item | Evidência |
|---|---|
| T198/T200 | Permissões **separadas**: `maintenance.read` para Admin./Gestor/Engenheiro; `maintenance.declare` só para `admin_plataforma`. Nenhum papel de leitura declara, altera ou exclui — verificado por rota, não só pela matriz |
| T201 | 0017 aplicada no Compose real; `scheduled_job` nasce com as duas rotinas; privilégios conferidos no banco: `INSERT=false`, `DELETE=false`, `UPDATE=true` |
| T202 | 8 casos por quatro superfícies — id direto, listagem, contagem e o **cálculo**. **Reprovação demonstrada**: com a política trocada por `USING (true)`, 6 dos 8 falham |
| T203 | 14 casos: declaração retroativa recusada pelo **banco**, e recusada também para o papel DONO; intervalo invertido; motivo vazio; leitura sem escrita para gestor e engenheiro; com a trilha impedida, a janela não é declarada |
| T205 | Sem `PUT`: alterar apagaria o `declared_at` que prova a declaração prévia. Corrigir é excluir e declarar — as duas auditadas |
| T206 | O relatório declara `manutencao.janelas`, `segundosExcluidos`, `responsaveis` e um rótulo pronto. Sem isso, 100% e "100% porque houve manutenção" ficariam indistinguíveis |
| T203 · sobreposição | Janelas sobrepostas são **aceitas** e o tempo **não é descontado duas vezes**: a união de 10h–12h e 11h–13h desconta 3 h, não 4 |
| T207 | 15 casos; o central roda **duas transações concorrentes** e um segundo com **dez**. Um teste sequencial passaria com qualquer implementação, inclusive sem lock |
| T208 | 19 casos: lease vencido reassumido, queda antes do commit não deixa rotina pela metade, alerta na terceira falha **uma vez só**, e **duas instâncias não drenam o mesmo alerta duas vezes** |
| T211 | `instrumentation.ts` sobe o laço **e a sondagem de saúde do 1A.1**, que também nunca era iniciada em produção — a tela relatava `desconhecido` para sempre |
| Piso | `lib/scheduler` a **96,25%**, com reprovação demonstrada: 160 linhas sem teste em `lease.ts` levam a 63,4% e o gate acusa |

**Defeito encontrado e corrigido no caminho**: `drenarAlertas` usava `ON CONFLICT ... DO NOTHING`, que
precisa **ler** para detectar o conflito — e a leitura passa pela cláusula `USING` da política, que
desde a 0015 é restrita ao par corrente. Evento de sistema não é legível por sessão de tenant, então
a drenagem falhava sob o papel de PRODUÇÃO com `new row violates row-level security policy`. Os testes
da US3 não pegaram porque gravavam pelo papel dono, que **no contêiner é superusuário e ignora RLS**
(registrado como **B-016**). O `ON CONFLICT` saiu: ele defendia um cenário que a transação única já
impedia, e o índice único de `event_id` continua como última barreira — levantando, em vez de engolir.

---

## Phase 6: Polish & Cross-Cutting

- [x] T173 [P] **Runbook de indisponibilidade da trilha** em `docs/runbooks/trilha-indisponivel.md`: diagnóstico, contenção, restabelecimento — e o que **não** fazer, porque desligar a falha fechada produziria operação crítica sem registro. Cobre os três estados separadamente: tempo/NTP, certificado e capacidade de gravar; e descreve a drenagem dos alertas pendentes — (FR-043)
- [x] T174 [P] Atualizar `deploy/compose/maintenance/RECOVERY.md` com o worker e a fila local: o que se perde quando o contêiner do worker é destruído com eventos retidos — (FR-021)
- [x] T175 [P] Documentar o pré-requisito de **NTP sincronizado** em `deploy/compose/README.md`, com o efeito de não tê-lo — **ADR-0012** — (FR-034)
- [x] T176 [P] Documentar em `deploy/compose/README.md` o **registro da identidade de serviço** como passo de instalação: emitir o certificado e registrar a identidade são dois atos, e faltar o segundo faz a fronteira recusar tudo silenciosamente — (FR-033)
- [x] T177 **B-002**: consolidar `switchScope` na rota `PUT /api/session/scope` ou remover o método, em `apps/web/lib/auth/session.ts` — com teste, e `lib/auth/session.ts` voltando ao piso de 90% — (FR-006)
- [x] T179 [P] Jornada ponta a ponta do 1A.2 em `apps/web/tests/e2e/hardening.spec.ts`: preflight pela interface, alerta no painel, reconhecimento, saúde dos quatro componentes — com `axe` nas telas novas — (SC-006, SC-007)
- [x] T180 Linha de base de desempenho da API interna em `apps/web/tests/integration/internal-api-latency.spec.ts`: p95 ≤ 500 ms **excluindo dependência indisponível**, registrada em `docs/performance-baseline-1a2.json` — (FR-038, SC-008)
- [x] T181 [P] Estender o verificador de rastreabilidade em `apps/web/tests/contract/traceability.spec.ts`: aceitar requisitos das **duas** specs (1A.1 e 1A.2) e a origem `Constitution:` para tarefas de infraestrutura de qualidade — (Constitution: Qualidade)

---

## Phase 7: B-007 — `event_id` repetido com conteúdo diferente

**Origem**: item **B-007** do backlog, incorporado a este incremento por decisão do responsável pelo
produto em 2026-08-27. Responde à pergunta CHK010 do checklist, que ficara sem tarefa.

**Numeração fora de ordem de execução**: estas cinco tarefas continuam a numeração em T182 porque
**identificadores nunca são reusados** e T101–T181 não podem ser renumeradas. Na prática elas
**executam junto da US2** (T146–T150) — o conflito é um desfecho do mesmo endpoint de ingestão — e a
regra de teste antes da implementação vale aqui como no resto: **T186 é escrita antes de T183–T185**.

**Meta**: o `event_id` já visto com conteúdo diferente deixa de ser confundido com reenvio. Hoje o
índice único sozinho rejeitaria a segunda gravação e a ingestão responderia `202` com `duplicates` — o
worker leria "recebi, já tinha" e removeria da fila **um evento que nunca foi gravado**. Uma trilha
que existe para não perder nada perderia o registro, em silêncio.

**Teste independente**: reenviar o mesmo evento byte a byte e confirmar `202`; reenviar o mesmo
`event_id` com `action` ou `params_masked` diferentes e confirmar `409 conflito_integridade`, o evento
na fila e o registro do conflito na trilha.

- [x] T182 Forma canônica e `payload_hash` em `apps/web/lib/audit/canonical.ts` e `apps/worker/netops_worker/ingest/canonical.py`: chaves ordenadas em todos os níveis, sem espaço insignificante, datas RFC 3339 em `Z` com milissegundos, ausente e nulo equivalentes, **`event_id` excluído**, e a comparação sobre o que **seria gravado** — depois da lista de permissão, não sobre o que chegou. Sobre essa forma, SHA-256 em hexadecimal minúsculo, acompanhado de `payload_schema_version` — **a definição é uma só e vale para os dois lados** — **depende de T111, T117** — **ADR-0013** — (FR-021)
- [x] T183 Deduplicação idempotente na ingestão em `apps/web/app/api/internal/audit-ingest/route.ts` e `apps/web/lib/audit/ingest-dedupe.ts`: mesmo `event_id` com **mesmo** `payload_hash` responde **`202` com `duplicates` incrementado**, nunca `409`; `accepted` e `duplicates` somam o lote. `payload_schema_version` diferente do persistido **não gera conflito** — hashes de versões diferentes não são comparáveis, e recusar produziria conflito falso em massa durante uma atualização (é a resposta de CHK001 para a ingestão) — **depende de T146, T182** — **ADR-0013** — (FR-021)
- [x] T184 Recusa de conflito em `apps/web/lib/audit/ingest-dedupe.ts` e no endpoint: mesmo `event_id` com `payload_hash` **diferente** responde **`409` com `conflito_integridade`**, e o worker **não** remove o evento da fila nem reenvia em laço. O `409` que ADR-0013 rejeita para o reenvio idêntico é o código certo aqui, pela razão oposta — o conflito **não** se resolve tentando de novo. A resposta cita o `event_id`, **nunca o conteúdo divergente** — **depende de T183** — **ADR-0013** — (FR-021)
- [x] T185 Evento de segurança `audit.integrity_conflict` em `apps/web/lib/audit/redact.ts` e `apps/web/lib/audit/integrity-conflict.ts` — **correção de caminho em 2026-08-30 (T217)**: o `allowlist.ts` do planejamento **nunca existiu**; a lista de permissão por ação vive em `redact.ts` desde o 1A.1, e criar um segundo arquivo para a mesma lista abriria a chance de duas listas divergirem. Grava grava `event_id`, hash recebido, hash persistido e identidade de serviço verificada — **nunca o conteúdo divergente**, que é dado de origem possivelmente comprometida. Com a trilha fora, o evento entra na **fila com falha fechada** de FR-021, pelo mesmo caminho da drenagem: perder o registro de uma adulteração porque a trilha estava indisponível é o inverso do que a falha fechada existe para garantir — **depende de T117, T150, T184** — **ADR-0013** — (FR-021, SR-006)
- [x] T186 Testes do conflito de integridade, escritos **antes** de T183–T185: paridade da canonicalização em `apps/web/tests/unit/canonical-parity.spec.ts` e `apps/worker/tests/test_canonical_parity.py`, alimentando os dois runtimes com os **mesmos vetores** e exigindo o mesmo hash — sem isso, uma divergência de implementação transformaria todo reenvio legítimo em conflito; reenvio idêntico e adulteração em `apps/web/tests/integration/ingest-integrity-conflict.spec.ts` (mesmo `event_id` com `action` ou `params_masked` diferentes → `409`, evento **não** gravado, conflito **na trilha**); indisponibilidade da trilha durante um conflito em `apps/web/tests/integration/ingest-conflict-fail-closed.spec.ts`; e o desfecho `409` no contrato, em `apps/web/tests/contract/worker-contracts.spec.ts` — **depende de T182** — **ADR-0013** — (FR-021, SR-006)

**Checkpoint**: reenvio e adulteração deixam de ter a mesma resposta, e a diferença entre as duas
chega à trilha em vez de se perder como duplicata.

---

## Phase 8: B-009 e B-010 — isolamento de rede real e lockfile

**Origem**: validação da Subfase 1.1 em 2026-08-27. O teste de isolamento passou **por nome** e falhou
**por IP**: de dentro do worker, `postgres` e `openbao` não resolvem no DNS, mas a conexão TCP direta ao
endereço IP **conecta**. `internal: true` na rede de dados não corrigiu. Itens **B-009** e **B-010** do
backlog, incorporados por decisão do responsável pelo produto.

**T187–T189 são BLOQUEADORES da Subfase 1.1**: ela não converge sem elas. A numeração vem depois de
T186 porque identificadores nunca são reusados; a execução é junto de T101–T105.

**O que a segmentação do Compose entrega, e o que não entrega**: entrega ausência de **nome** (DNS
separado) e ausência de **credencial** (sem `BAO_TOKEN`, sem `DATABASE_URL`). **Não** entrega ausência
de **rota** — e era essa que o desenho prometia. As três juntas seriam defesa em profundidade; só as
duas primeiras deixam a promessa maior que a entrega.

- [x] T187 Política de firewall do host em `deploy/host-firewall/{netops-isolation.sh,apply.sh}`, **ancorada na chain `DOCKER-USER`** — o diagnóstico da VM homologada em 2026-08-27 mostrou que o Docker cria `FORWARD` com `priority filter`, a **mesma** do desenho original: duas chains no mesmo hook e prioridade têm ordem de avaliação **indefinida**, e "às vezes bloqueia" é o pior resultado para uma garantia. `DOCKER-USER` é consultada antes das chains de encaminhamento do Docker e existe para isto. Nega **egress** do worker para PostgreSQL e OpenBao **inclusive por IP**; preserva `established,related`; permite **apenas** DNS necessário e HTTPS para `web:3443`. Casa pela **interface e sub-rede** da rede Docker, **nunca por IP de contêiner**, e sobrevive a recriação. Cada regra leva `-m comment --comment "netops-isolation:<nome>"`. **Nenhum `flush`**, e nenhuma alteração em chain gerenciada pelo Docker além de inserir e remover regras identificáveis na `DOCKER-USER`. **Idempotente** (`iptables -C` antes de `-I`), com **rollback** em falha parcial. Exige **`br_netfilter` com `net.bridge.bridge-nf-call-iptables=1`**, habilitado de forma **persistente** por `bootstrap-host.sh`: sem ele, tráfego **dentro** da bridge é comutado em camada 2, não chega ao netfilter, e o worker alcança **qualquer** porta do `web` — medido em 2026-08-27, com a regra `permite-web` inócua. A política **recusa aplicar** se o módulo não estiver ativo. Falha fechada: sem política aplicada, a instalação **não sobe** — **ADR-0010** — (SR-008, FR-019, FR-032)
- [x] T188 Teste de aceitação de isolamento em `deploy/host-firewall/tests/test_isolation.sh` e `apps/web/tests/integration/worker-network-isolation.spec.ts`: de dentro do worker, prova recusa a PostgreSQL e OpenBao **por nome DNS e por endereço IP**, e prova que `web:3443` continua alcançável. O caso por IP é o que importa: a verificação por DNS passa hoje e **esconde** o furo. Cobre também as propriedades operacionais da política: **aplicar duas vezes não duplica regra**, **limpar duas vezes não falha**, **falha parcial reverte** o que foi inserido, e **regra de terceiro na `DOCKER-USER` sobrevive** à limpeza — uma política que destrói configuração alheia é defeito, não rigor. Cobre também que o worker alcança **apenas** a porta da fronteira dentro da bridge. **Um caso fica adiado**: a preservação de conexão **estabelecida** só pode ser exercitada quando existir listener mTLS em `web:3443` — **depende de T136** para fechar. Usar `web:3000` como equivalente seria provar outra coisa e chamá-la pelo nome errado — **depende de T187** — (SR-008, FR-019)
- [x] T189 [P] Documentar a política e os ambientes em `deploy/host-firewall/README.md`, `deploy/compose/README.md` e `docs/runbooks/isolamento-de-rede.md`: como aplicar, como verificar, o que fazer quando o teste por IP falha, e a **matriz de ambientes homologados** — Linux com nftables/iptables é o alvo do MVP on-premises; **Docker Desktop e OrbStack ficam NÃO HOMOLOGADOS** para esta garantia enquanto não passarem no teste por IP, e servem só a desenvolvimento — **depende de T187, T188** — (SR-008)
- [x] T190 [P] **B-010**: alinhar `package.json` e `pnpm-lock.yaml` — decidir se `@axe-core/playwright` pertence ao raiz ou a `apps/web` (T179 usa `axe`), regravar o lockfile e confirmar que **`pnpm install --frozen-lockfile` passa em ambiente limpo**. `--no-frozen-lockfile` é diagnóstico, **não solução**: em CI o congelado é o padrão, e afrouxá-lo permanentemente trocaria uma instalação reprodutível por uma que muda sozinha — (Constitution: Qualidade)

**Checkpoint**: o worker não alcança banco nem cofre **por rota**, e isso é provado por um teste que
tenta o endereço, não só o nome.

---

## Phase 9: Ambiente de validação Linux homologado

**Origem**: decisão do responsável pelo produto em 2026-08-27, ao receber o relatório de T187–T190. A
política nftables **carrega, valida e falha fechada** em Linux, mas o **bloqueio efetivo por IP nunca
foi exercitado**: a máquina de desenvolvimento é macOS/Docker Desktop, o ambiente que a própria
decisão declara não homologado.

**O problema que estas tarefas resolvem**: hoje a garantia central do isolamento depende de alguém
lembrar de rodar `test_isolation.sh` à mão, num host que talvez não exista. Uma garantia que ninguém
executa é uma afirmação. **T188 não é aceita enquanto os cinco casos não passarem em ambiente
homologado**, e a Subfase 1.1 não converge sem isso.

**Repositório remoto configurado (2026-11-29)**: T193 implementa ADR-0014 + `.github/workflows/isolation.yml`
(self-hosted `linux,netops-isolation`) e o check de artefatos em `ci.yml`. O ambiente T191/T192 continua
pré-requisito do runner.

- [x] T191 **Conferir** e documentar o **ambiente Linux homologado** — não há provisionamento: a VM já existe, e o que vem antes de qualquer comando é o **checklist pré-execução** do runbook — em `deploy/host-firewall/ENVIRONMENT.md` e `docs/runbooks/ambiente-validacao-linux.md`: Docker Engine nativo (não Docker Desktop), `nftables` com `nft` no host, kernel com `nf_tables`, `sudo` sem TTY para o usuário de validação, e os requisitos mínimos de CPU, memória e disco para subir os quatro serviços. **Ambiente escolhido em 2026-08-27: VM Linux controlada pela Renove**, já existente — a VPS dedicada que chegou a ser aprovada foi dispensada por desnecessária: provisionar infraestrutura nova para uma capacidade que a organização já tem seria custo recorrente sem contrapartida. Requisitos **inalterados**: Debian 12 ou Ubuntu 22.04+, Docker Engine oficial, Compose v2, `nftables`, `sudo` sem TTY, **2 vCPU, 4 GB RAM e 20–40 GB de disco**. A mesma VM serve como **runner self-hosted** quando houver repositório remoto. O host **não expõe porta de aplicação à rede**: acesso por túnel SSH. **Nada é executado na VM antes do checklist pré-execução conferido** — **depende de T187** — (SR-008, FR-019)
- [x] T192 Roteiro de validação de ponta a ponta em `deploy/host-firewall/validate-environment.sh` e `docs/runbooks/ambiente-validacao-linux.md`: emite a PKI, cria as redes com `up --no-start`, aplica a política, sobe os quatro serviços, roda `tests/test_isolation.sh` e o `vitest` de `worker-network-isolation.spec.ts`, e **remove as regras e os contêineres ao final, inclusive quando algum passo falha** (`trap`). A limpeza não é cortesia: regra órfã num host de validação vira regra órfã num host de produção quando alguém copia o procedimento. Sai diferente de zero se qualquer passo falhar — **depende de T188, T191** — (SR-008)
### Evidências do Polish e de B-016 — 2026-08-30

| Item | Evidência |
|---|---|
| **B-016** | `db/migrations/0018_papel_administrativo.sql` — três papéis: `netops_owner` (DDL, **NOSUPERUSER e NOBYPASSRLS**), `netops_admin` (provisionamento e expurgo, NOSUPERUSER com BYPASSRLS declarado) e `netops_app` inalterado. O usuário do contêiner passa a ser `netops_boot`, aplica as migrações e some |
| B-016 · prova | `tests/integration/papeis-do-banco.spec.ts` — 13 casos: atributos dos três papéis; nenhuma conexão do harness usa o bootstrap; **o dono é de fato submetido à RLS** (sem escopo não lê a trilha, e não cria organização); as tabelas pertencem a ele |
| B-016 · alcance | 51 arquivos de teste convertidos: fixture por `h.admin`, comportamento por `h.app`, e `h.owner` onde o ponto é a política valer para o dono. `h.appUrl` substitui a montagem por texto da URL, que virara no-op silenciosa |
| B-016 · achado | As três funções `SECURITY DEFINER` (`user_scopes`, `probe_scope`, `admin_scan`) precisaram passar a `netops_admin`: com o dono sob RLS, o login recusaria todo mundo e a sonda relataria "nenhuma organização ativa" |
| B-016 · defeito 2 | `classificarLote` lia `audit_log` direto e não enxergava o próprio reenvio em escopo de sistema — reenvio virava violação de chave única. **`db/migrations/0019_identidade_de_evento.sql`**: função de superfície mínima, devolve id, hash e versão, nunca conteúdo |
| T173 | `docs/runbooks/trilha-indisponivel.md` — o que **não** fazer primeiro; os três estados separados (tempo/NTP, certificado, capacidade de gravar); contenção com a fila do worker; drenagem e a lacuna declarada |
| T174 | `RECOVERY.md` com os Casos 4, 5 e 6: chaves do Transit **não recuperáveis por construção**, fila local do worker perdida ao destruir o contêiner, e alertas com auditoria pendente após restauração |
| T175 | `deploy/compose/README.md` — NTP como pré-requisito, com o efeito de não tê-lo: deriva vira "certificado ainda não válido" e manda o operador renovar um certificado bom |
| T176 | Mesma seção — registrar a identidade é o **segundo ato**; o DN precisa estar em RFC 2253, e rotação de folha exige registrar a nova impressão |
| T177 | `switchScope` virou a única descrição da troca (B-002). A rota a chama; o `interval '30 minutes'` literal que ignorava `SESSION_IDLE_MINUTES` sumiu. 3 casos novos, incluindo o que proíbe recriar a lógica em linha |
| T179 | `tests/e2e/hardening.spec.ts` — preflight pelo caminho real (provisiona e pergunta), tela de alertas, reconhecimento idempotente, saúde dos cinco componentes, retenção que não encurta e janela retroativa recusada. `axe` em cada tela. **4 casos e2e verdes** |
| T180 | `tests/integration/internal-api-latency.spec.ts` + `docs/performance-baseline-1a2.json` — p95 **25,9 ms** contra limite de 500 ms, com a exclusão de indisponibilidade aplicada no mesmo caminho que roda em produção |
| T107 | `.github/workflows/ci.yml` já executa `python -m pytest` em `apps/worker` (passo "Testes do worker") e `docker build --target run` do `worker.Dockerfile`. Conferido linha a linha em 2026-08-30; a tarefa estava aberta por não ter sido marcada, não por faltar o passo |
| T181 | Rastreabilidade estendida às **duas** specs, com `(Constitution: ...)` como origem válida. Seis casos, incluindo a não reutilização de identificador retirado e a ausência de colisão entre incrementos |

**Defeito de infraestrutura de teste corrigido no caminho**: o preparo do e2e criava os contêineres e
encerrava, e o reaper do Testcontainers os derrubava segundos depois — o banco sumia no meio da
jornada, com `ECONNREFUSED` numa porta que existia havia instantes. O reaper foi desabilitado para o
preparo; quem derruba é o `global-teardown`, pelos identificadores gravados, que já era o desenho.

---

- [x] T193 [P/I] Gate de CI de isolamento (ADR-0014 + `.github/workflows/isolation.yml` self-hosted `linux,netops-isolation` + check de artefatos em `ci.yml`) — evidência 2026-11-29 — (Constitution: Qualidade)

**Checkpoint**: existe um host onde `test_isolation.sh` roda de verdade, o procedimento é reprodutível
por quem não o escreveu, e o ambiente volta ao estado anterior mesmo quando a validação falha.

---

## Phase 10: Endurecimento da administração — descoberto ao implementar T119

**Origem**: implementação de T119 em 2026-08-28. Duas correções que **não tinham tarefa** e nasceram
de decisões do responsável pelo produto durante a execução. Registradas aqui **depois de feitas**, para
rastreabilidade formal — a entrega está no commit `4bde79e`, e nenhuma delas foi planejada antes.

**O que as une**: as duas existem porque um script administrativo foi **executado de verdade** pela
primeira vez. Ler SQL e concluir que ele funciona é o erro que estas duas tarefas documentam.

- [x] T194 Migração `db/migrations/0014_service_identity_revogacao.sql`: trigger `BEFORE UPDATE` que impede identidade de serviço revogada de **voltar a ativa**, de ter a **data de revogação reescrita** e de ter o **certificado rotacionado** — o último seria ressuscitá-la por porta lateral. **`CHECK` não serviria**: ele enxerga apenas a linha resultante, e `ativa` é estado válido; o que precisa ser recusado é a **transição**, e transição exige comparar `OLD` com `NEW`. **Sem cláusula de papel — vale para o dono**, que é quem escreve nesta tabela: a 0009 garantia coerência entre `status` e `revoked_at`, mas não direção, e bastava limpar a data junto para reativar. Testes sob papel **owner** em `apps/web/tests/integration/admin-scripts-psql.spec.ts` — commit `4bde79e` — (FR-033, SR-005)
- [x] T195 Correção de `db/maintenance/administer_organization.sql`, script do **1A.1** que **nunca funcionou**: `psql` não interpola `:'variavel'` dentro de `DO $$ … $$`, porque o corpo é dollar-quoted e chega literal ao servidor. Falhava em `IF :'acao' = 'criar' THEN` com `syntax error at or near ":"`. Atravessou o incremento inteiro porque **nada o executava** — o quickstart manda rodá-lo como passo de instalação, e nenhum teste chamava o caminho. Parâmetros passam a entrar por **tabela temporária** criada fora do bloco, e os valores vão **crus**: `:'variavel'` faz o psql citar e escapar, que é também a defesa contra injeção. Teste com **`psql` real, sem substitutos**, exercitando **criar, alterar e ação inválida**, em `apps/web/tests/integration/admin-scripts-psql.spec.ts` — commit `4bde79e` — (FR-001, Constitution: Qualidade)

**Checkpoint**: os dois scripts administrativos da plataforma foram executados de verdade, e o que
antes valia por leitura passou a valer por evidência.

---

## Cobertura de Requisitos (requisito → tarefas)

| Requisito | Tarefas |
|---|---|
| FR-017 | T112, T151, T161, T163 |
| FR-018 | T112, T152, T162 |
| FR-019 | T105, T120, T128, T145, T146, T148, T187, T188, T191 |
| FR-020 | T141, T147 |
| FR-021 | T111, T142, T143, T144, T148, T149, T150, T158, T165, T174, T182, T183, T184, T185, T186 |
| FR-032 | T101, T103, T105, T106, T131, T136, T187 |
| FR-033 | T109, T119, T120, T121, T122, T126, T127, T132, T176 |
| FR-034 | T125, T135, T138, T139, T175 |
| FR-035 | T133, T134, T140 |
| FR-038 | T157, T167, T168, T180 |
| FR-039 | T169 |
| FR-041 | T110, T157, T167 |
| FR-042 | T153, T160 |
| FR-043 | T113, T153, T154, T155, T156, T158, T159, T164, T165, T166, T170, T171, T172, T173 |
| SR-005 | T109, T120, T126, T127, T141, T145, T146, T147, T155 |
| SR-006 | T142, T150, T153, T185, T186 |
| SR-009 | T151, T161 |
| SC-006 | T141, T179 |
| SC-007 | T131, T138, T179 |
| SC-008 | T168, T180 |
| SC-009 | T133 |
| SC-011 | T151, T152, T162 |
| SC-012 | T157, T167 |

### Requisitos herdados do 1A.1 exercitados aqui

| Requisito | Tarefas |
|---|---|
| FR-006 (B-002) | T177 |
| FR-009 / FR-010 (RBAC) | T114, T115, T116 |
| FR-016 (lista de permissão) | T117, T118 |
| FR-047 (auditoria transacional) | T159, T165, T170 |
| SR-002 | T156 |
| SR-007 | T129 |
| SR-008 | T104, T105, T121, T129, T130, T133, T140, T187, T188, T189, T191, T192 |
| SR-011 / SR-012 | T116 |
| Constitution: Qualidade | T102, T107, T108, T178, T181, T190, T193 |

---

## Dependencies

```text
Setup (T101-T107)      ← T108 movida para a US3, com T178
   ↓
Foundational (T109-T130)   ← BLOQUEIA todas as jornadas
   ↓  contrato+matriz (T114-T116) e allowlist (T117-T118) vêm ANTES de qualquer rota
   ↓  identidade+claim (T119-T122) vêm ANTES da fronteira
   ↓  T123, T124 e T137 RETIRADAS — preflight resolvido na aplicação (T140)
US1 (T131-T140) ← fronteira; pré-requisito das demais
   ↓
US2 (T141-T150) ← ingestão; depende da fronteira da US1
   ↓
US3 (T151-T172)
   ↓
Polish (T173-T181)

B-007 (T182-T186) ← numeração posterior, execução junto da US2: depende de T111, T117, T146 e T150

B-009 (T187-T189) ← BLOQUEIA a conclusão do Setup: T105 não é aceita sem a política de firewall
B-010 (T190)      ← independente de tudo; corrige o lockfile

Ambiente (T191-T193) ← T188 não é ACEITA sem T191 e T192: sem host homologado,
                       o teste por IP não roda, e a garantia fica no papel
```

**A US2 depende da US1** de forma mais forte que no 1A.1: sem canal autenticado, não há de onde vir um
evento ingerido com identidade verificada. A US3 é a mais independente das três.

**T119 antes de tudo que atravessa a fronteira**: sem identidade registrada, todo teste de US1 falha
por recusa legítima, e o diagnóstico é caro justamente porque o sistema está correto.

## Parallel Execution Examples

- **Setup**: T102, T103, T104, T106, T107 juntas depois de T101.
- **Foundational**: as cinco migrações (T109–T113) juntas; depois T115–T118 juntas; T126–T130 juntas.
- **US1**: T131–T135 juntas; depois T138 e T139 juntas.
- **US2**: T141–T145 juntas; T148 paralela a T146.
- **US3**: T151–T159 juntas; depois T161, T162, T164, T167, T168, T171, T172 juntas; T108 e T178 fecham a fase, depois de T161 e T164.
- **Polish**: T173, T174, T175, T176, T179, T181 juntas. (T178 migrou para a US3.)
- **B-007**: T182 e as duas metades de T186 (paridade e conflito) juntas; T183–T185 são sequenciais sobre o mesmo endpoint.
- **B-009/B-010**: T190 é paralela a tudo; T187 → T188 → T189 são sequenciais.
- **Ambiente**: T193 é paralela; T191 → T192 são sequenciais e fecham a aceitação de T188.

## Implementation Strategy

**MVP = Setup + Foundational + US1** (T101–T140: 40 identificadores, **37 tarefas ativas**), **mais T187–T189** e **T191–T192**, que bloqueiam a conclusão do Setup. Ao final, existe uma fronteira autenticada que
recusa quem não deveria passar, com identidade registrada e verificada do lado certo, e um preflight
que verifica sem ler.

**O incremento completo são 92 tarefas ativas** — 81 do planejamento original, mais cinco de B-007 (T182–T186), quatro de B-009/B-010 (T187–T190), três do ambiente de validação (T191–T193) e duas do endurecimento da administração (T194–T195), menos as três retiradas pela revisão de isolamento (T123, T124, T137). Identificadores emitidos: 95 (T101–T195).

**Não gere tarefas do 1B nem do Incremento 2 antes da convergência deste.**

---

## Phase 12: Convergence

Achados do exame de convergência de 2026-08-30, comparando o código presente com `spec.md`,
`plan.md` e `tasks.md`. Cada item traz a origem e o tipo de lacuna. **Nenhuma tarefa anterior foi
alterada**; a numeração continua em T212.

O padrão que atravessa quatro dos cinco: **módulo escrito, testado e sem chamador**. O teste
unitário passa, a cobertura sobe, e a garantia não existe em produção — é a mesma família do defeito
que B-011 encontrou na fronteira mTLS e do que B-016 encontrou na drenagem.

- [x] T212 **CRITICAL** — Classificar falha de TLS e certificado como estado próprio na sondagem do worker, em `apps/web/lib/health/probe.ts`: `probeWorker` devolve `indisponivel` com "não respondeu à verificação" para qualquer falha, inclusive certificado vencido ou de outra CA. `lib/identity/tls-error.ts` já classifica e não tem chamador nenhum. Apresentar certificado como indisponibilidade manda o operador olhar o serviço enquanto o problema é a PKI — (FR-034, SC-007) — **contradicts**
- [x] T213 Alertar antes do vencimento dos certificados de serviço, ligando `lib/identity/cert-expiry.ts` a `lib/alerting/emit.ts`: 30 dias em `atencao`, 7 dias em `critico`. O módulo existe, tem teste e nenhum consumidor — hoje a plataforma descobre o vencimento quando a fronteira para — (FR-034, US1/AC6) — **missing**
- [x] T214 Ligar a retentativa de webhook ao agendador em `apps/web/lib/scheduler/runner.ts`: `rotinasPadrao` registra `webhook_retry` como no-op, e `entregarAlerta` — com backoff, teto de tentativas e assinatura — nunca é chamada em produção. Reagendar pelo `next_attempt_at` que `webhook_delivery` já grava — (FR-043, ADR-0011) — **partial**
- [x] T215 Expor o relatório de disponibilidade sob `health.read`, em rota ou na tela de saúde: `lib/observability/metrics.ts` calcula janela, orçamento de erro e exclusão por manutenção, e não tem consumidor. Uma meta que ninguém consegue consultar não é acompanhada — (FR-038, FR-041, SC-008, SC-012) — **partial**
- [x] T216 Resolver o escopo verificado da ingestão em `apps/web/app/api/internal/audit-ingest/route.ts`: a chamada passa `null` como escopo verificado, então todo evento do worker cai em escopo de sistema e US2/AC2 é inalcançável. `service_identity` não tem `org_id` por decisão (ADR-0010) — ou o escopo verificado passa a vir da claim, ou a spec registra que AC2 não se aplica a este incremento. **Exige decisão do responsável pelo produto antes da implementação** — (FR-020, US2/AC2, SC-006) — **partial**

### Evidências da convergência — 2026-08-30

| Tarefa | Evidência |
|---|---|
| T212 | `probeWorker` passa por `classificarFalhaTls`: certificado vencido, CA desconhecida e revogado viram estado `[CERTIFICADO]` em `degradado`; só falha de serviço permanece `indisponivel`. 4 casos unitários, incluindo a prova de que o outro lado da distinção permanece |
| T213 | `lib/identity/cert-watch.ts` + rotina `cert_expiry` no agendador (**migração 0020**). 30 dias em `atencao`, 7 em `critico`, vencido e **ilegível** também alertam — certificado que não se consegue ler é, para a fronteira, indistinguível de um que não vale. Alerta em escopo de sistema, sem duplicar |
| T214 | `reentregarPendentes` no agendador reencontra o que venceu por `next_attempt_at` e chama `entregarAlerta`. O assinador é montado **só quando há trabalho**; falha de um alerta não derruba o lote |
| T215 | `app/api/availability/route.ts` sob `health.read`, publicada no contrato. Devolve as duas metas, o orçamento restante, o tempo fora da janela e o que a manutenção excluiu — com quem declarou. `24x7` é opt-in explícito |
| T216 | `lib/identity/claim-verify.ts` — gêmeo em TypeScript do validador do worker. **12 casos unitários** (algoritmo imposto, `kid` desconhecido, corpo adulterado, tolerância nos dois sentidos, escopo malformado) e **7 de integração** na rota: claim com escopo grava no par verificado, sem escopo grava em sistema, assinatura inválida para a requisição, sujeito divergente é recusado, e `org_id` no corpo continua sendo só alegação |

**Limitação encontrada ao aplicar a 0018 na instalação da VM**: `netops_owner` é o papel de bootstrap
do cluster naquele volume (`oid = 10`) e o PostgreSQL recusa rebaixá-lo. A migração passou a **parar
com erro explícito** em vez de aplicar pela metade — meia aplicação pareceria correção. Volume novo
nasce correto; a VM está registrada em **B-017**.

**Defeito encontrado ao ligar T216**: a rota não fixava o escopo na transação, e a RLS recusava o
evento de tenant — o worker receberia 500 por uma gravação correta. `set_config(..., true)` antes da
inserção, local à transação, como nas demais rotas.

---

## Phase 13: Convergence (segunda passagem)

Exame de 2026-08-30, após T212–T216. Os cinco achados da primeira passagem estão fechados, e a
varredura por **módulo sem consumidor** — que os havia produzido — não encontra mais nenhum. Restam
dois itens de baixa severidade, e nenhum bloqueia a convergência funcional do incremento.

- [x] T217 **Correção de caminho** em quatro tarefas concluídas cujo arquivo nomeado nunca existiu, com a divergência registrada em cada linha: T115 (feito no pacote de contratos), T132 (feito no arquivo do servidor mTLS), T133 (feito junto dos quatro desfechos do preflight) e T185 (feito em `redact.ts`, onde a lista de permissão já vivia). A garantia existia nos quatro casos; o que apontava para o vazio era o registro — e rastreabilidade que aponta para arquivo inexistente engana quem for conferir. Acompanha um **gate** em `tests/contract/traceability.spec.ts` que reprova tarefa citando arquivo ausente, para que a arrumação não decaia — (Constitution: Qualidade)
- [x] T218 Recusar com código próprio a claim cujo escopo nomeie organização ou ambiente inexistente, em `apps/web/app/api/internal/audit-ingest/route.ts`: hoje a chave estrangeira de `audit_log.org_id` barra a gravação e a integridade se sustenta, mas o worker recebe `500` onde deveria receber recusa classificada. É o mesmo raciocínio de FR-034 aplicado à ingestão: erro interno esconde a causa de quem precisa agir — (FR-020, SC-006) — **partial**

### Evidências do encerramento — 2026-08-30

| Tarefa | Evidência |
|---|---|
| T217 | Quatro linhas corrigidas, cada uma dizendo o caminho planejado, o real e **por que** o real é melhor: as ações vivem no pacote de contratos; os casos de claim ficam junto do canal que atravessam; a ausência de leitura fica junto dos quatro desfechos, contra o mesmo cofre; a lista de permissão fica onde já vivia, porque duas listas divergem. O **gate novo** reprova qualquer tarefa que cite arquivo inexistente, ignorando as linhas que declaram a correção — documentar a ausência não pode reprovar o gate |
| T218 | `audit-ingest/route.ts` recusa com **422 `escopo_inexistente`** a claim cujo par não exista, antes de gravar. A checagem fixa o escopo antes de consultar, porque `organization` e `environment` estão sob RLS — sem isso o par legítimo seria recusado pelo motivo errado. 4 casos: par inexistente, par CRUZADO (cada metade existe, o par não), a recusa sobrevivendo na trilha em escopo de sistema, e o par válido continuando aceito |
