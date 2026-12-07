# Backlog — itens encaminhados

Itens identificados durante a implementação e conscientemente adiados, com a decisão registrada.
Não são pendências esquecidas: cada um tem origem, razão do adiamento e o que precisa acompanhar a
entrega quando for retomado.

## B-001 · Redefinição administrativa de credencial de usuário

**Origem**: Fase 3 do Incremento 1A.1 (T040) · **Aberto em**: 2026-08-27 · **Decisão**: adiar
(responsável pelo produto, 2026-08-27)

A tarefa T040 cita "telas de login e redefinição", mas o contrato do 1A.1 não publica rota de
redefinição, e SR-012 exige apenas que **não exista caminho de recuperação** — o que já está
implementado e coberto por teste negativo (`secret-not-recoverable.spec.ts`). A redefinição, portanto,
não é lacuna de segurança: é funcionalidade administrativa ainda não especificada.

Quando for retomada, a entrega precisa incluir, juntas:

- rota e contrato versionado, com os desfechos de erro sanitizados;
- ação declarada na matriz de permissão — sem ela a rota nasce morta (ver ADR-0009);
- evento de auditoria transacional, com lista de permissão de campos que **não** inclua o segredo,
  novo ou antigo;
- revogação de todas as sessões ativas do usuário no mesmo ato, pela mesma razão de FR-007;
- critérios explícitos: quem pode redefinir para quem, se o segredo é entregue por canal fora de
  banda, e se a primeira autenticação exige troca obrigatória.

## B-002 · Consolidar ou remover `switchScope` — **RESOLVIDO** (T177, 2026-08-30)

**Origem**: Fase 3 do Incremento 1A.1 · **Aberto em**: 2026-08-27 · **Decisão**: adiar
(responsável pelo produto, 2026-08-27)

`lib/auth/session.ts` exporta `switchScope`, mas a rota `PUT /api/session/scope` faz a troca em
linha — revoga a sessão anterior, emite a nova e audita, tudo no próprio handler. O resultado é uma
função de domínio sem chamador e um caminho crítico cuja lógica mora na borda HTTP. Hoje isso aparece
como 79% de cobertura em `lib/auth/session.ts`.

A duplicação é o risco real: duas descrições da mesma regra divergem na primeira alteração que tocar
só uma delas.

Resolver por uma das duas vias, com teste correspondente:

- a rota passa a chamar `switchScope`, que absorve revogação e emissão; ou
- `switchScope` é removida, e a regra fica declaradamente na rota.

A segunda opção só é aceitável se a troca de escopo continuar existindo em um único lugar.

## B-003 · Auditoria de tentativa de login sem organização verificável

**Origem**: Fase 4 do Incremento 1A.1 (T043) · **Aberto em**: 2026-08-27 ·
**Estado**: **fechado** na aceitação PRD (`feature/prd-100-aceitacao`) — `recordLoginAttempt`
grava via `recordSystemAudit` (`org_id`/`environment_id` nulos) quando não há escopo
verificável; RLS de tenant não enxerga; retenção 90 dias no writer de sistema.

Relacionado: a ingestão de eventos originados fora do processo da aplicação (ADR-0007).

## B-004 · Teste periódico de restauração de backup

**Origem**: Fase 6 do Incremento 1A.1 (T066) · **Aberto em**: 2026-08-27 · **Decisão**: registrar,
fora do escopo deste incremento

**Retomado no Incremento 4.1 (W4)**: scripts `backup-logical.sh`, `restore-drill.sh`,
`restore-drill-standalone.sh`; drill mensal em clone efêmero; evidência sanitizada. **Estado**:
`NETOPS_DRILL_CONFIRM=1` na VM com `resultado=pass` (evidência `docs/ops/evidence/restore-drill-20260906.md`);
assinatura do Operador de Plataforma **pendente** (T781). W5 permanece bloqueado até assinatura +
confirmação explícita do PM.

`RECOVERY.md` documenta como restaurar banco e cofre e declara o que é irrecuperável em cada perda.
O que ele não cobre — e diz isso explicitamente — é a verificação de que os backups **de fato**
restauram.

Um backup nunca testado é uma suposição, não um plano. E o custo de descobrir isso é assimétrico:
descobre-se sempre no pior momento, com o cliente esperando.

Quando for retomado, precisa definir: periodicidade da restauração de teste, ambiente onde ela roda,
quem confirma o resultado, e o que acontece quando falha. Também vale medir o tempo de recuperação de
ponta a ponta — hoje ele é desconhecido, e desconhecido não é sinônimo de curto.

Relacionado: metas de disponibilidade e janela operacional acordada entram com o 1A.2, e é natural
que a periodicidade da restauração de teste seja decidida junto com elas.

## B-005 · Destino após o login bem-sucedido

**Origem**: Fase 6 do Incremento 1A.1 (T063) · **Aberto em**: 2026-08-27 · **Decisão de produto
tomada em 2026-08-27; implementação adiada** para o próximo incremento funcional, por estar fora das
tarefas previstas para a Fase 6.

**Retomado e implementado no Incremento 4.1 (W2/W3)**: navegador `303`+`Location`; API `204`;
1/N/0 pares; zero pares → sessão + `/sem-escopo` (D2); migrações 0032/0033. **Estado**: código +
testes de integração auth-routes verdes na VM; E2E/cobertura/converge conforme relatório W1–W4.

`POST /api/auth/login` responde 204 por contrato e emite o cookie de sessão. O que o contrato do
1A.1 **não** define é para onde o operador vai depois — a jornada de teste navega por conta própria,
e um usuário real ficaria parado na tela de login com a sessão já criada.

Não é defeito: o comportamento é o especificado. É decisão de produto que faltava, e ela está
tomada. O comportamento aprovado:

- **Exatamente um par organização+ambiente ativo e autorizado**: redirecionar direto para esse
  escopo. Escolher por ele quando não há escolha a fazer é o certo — um seletor de um item só é
  cerimônia.
- **Mais de um par disponível**: redirecionar para o seletor de escopo. A plataforma não adivinha
  qual tenant o operador quer; escolher por ele aqui seria colocá-lo em produção quando ele queria o
  laboratório.
- **Nenhum escopo disponível**: exibir estado explícito de acesso sem escopo, **sem revelar dados de
  outras organizações** — nem nomes, nem contagens, nem a informação de que existem outras.

Quando for retomado, a entrega precisa incluir, juntas:

- atualização de `spec.md` e `tasks.md` ANTES da implementação — o gate de rastreabilidade recusa
  tarefa sem requisito e requisito sem tarefa;
- o destino no contrato de `POST /api/auth/login`, que hoje declara apenas 204;
- teste de jornada para os três casos, incluindo o de escopo único, que é o mais fácil de quebrar
  quando alguém acrescenta um segundo par;
- verificação de que o estado sem escopo não vaza existência de outras organizações — o mesmo
  cuidado que `SemEscopo` já aplica hoje.

Nota de implementação: hoje o login já recusa com 401 o usuário sem nenhum par ativo, com a mesma
resposta de credencial inválida (SR-010). Esse caminho precisa ser reconsiderado junto com esta
decisão: um usuário que existe mas perdeu todos os perfis merece o estado explícito descrito acima,
e não a recusa que sugere credencial errada. A troca envolve decidir o que é mais grave — um oráculo
de existência de usuário, ou um operador investigando a senha quando o problema é perfil.

## B-006 · `org.update` na matriz sem rota que a exerça

**Origem**: Fase 7 (convergência), T069 · **Aberto em**: 2026-08-27 · **Decisão**: aceitar a
assimetria (responsável pelo produto, 2026-08-27)

A administração de organização — criar, alterar nome e políticas de retenção e frescor — ficou
**fora do caminho da aplicação**, em `db/maintenance/administer_organization.sql`, sob o papel dono.
A razão é estrutural: `organization` está sob RLS por `id = current_org()`, e criar a primeira
organização acontece antes de existir sessão. As alternativas eram acrescentar `org.create` à matriz
com mais uma função `SECURITY DEFINER`, ou tirar a criação da aplicação. Escolheu-se a segunda.

**A consequência aceita** é o oposto do que o ADR-0009 estabeleceu: lá, rota publicada sem célula na
matriz é rota morta. Aqui é **célula sem rota** — `org.update` permanece declarada e é exercida
apenas por `PUT /api/retention-policies`, que cobre a retenção mas não o nome nem o frescor.

Quando a administração de organização voltar ao escopo de produto, reavaliar:

- se `org.update` deve ganhar rota completa (nome, retenção, frescor) ou se a parte não coberta
  migra para uma ação própria;
- se o provisionamento de tenant merece `org.create` com política própria no banco, ou continua
  administrativo.

**Atualização de 2026-08-27**: a divergência com SC-001 foi resolvida na própria especificação, por
decisão do responsável pelo produto — FR-001 e SC-001 agora declaram que o provisionamento da
organização inicial e do primeiro administrador ocorre por script administrativo sob o papel `owner`,
fora da interface, no MVP on-premises. A jornada parte desse estado. O que permanece em aberto neste
item é apenas a criação de organizações por interface ou API, com requisitos próprios de
inicialização, controle de acesso, auditoria e isolamento.

---

## B-007 — `event_id` repetido com conteúdo diferente — **INCORPORADO AO 1A.2**

**Origem**: `/speckit.analyze` do Incremento 1A.2, 2026-08-27 (checklist CHK010, sem tarefa
correspondente após a rodada de correções).

**Situação**: **fechado em 2026-08-27**, por decisão do responsável pelo produto, que optou por não
adiar. Deixou de ser item de backlog e virou escopo do 1A.2: **T182–T186**, ADR-0013 (seção "`event_id`
repetido com conteúdo DIFERENTE"), `audit-ingest-v1.yaml` 1.2.0 e CHK010. **A decisão pedida abaixo foi
tomada: rejeitar com código próprio** (`409 conflito_integridade`) e alertar como evento de segurança
(`audit.integrity_conflict`). O texto original fica preservado como registro de por que o adiamento foi
considerado e depois revertido.

**O que está em aberto**: a deduplicação de ADR-0013 responde ao reenvio do **mesmo** evento. Ela não
diz o que fazer quando chega um `event_id` já visto **com conteúdo diferente** — que não é reenvio, é
colisão ou adulteração. Hoje o índice único simplesmente rejeitaria a segunda gravação, e o worker
receberia `202` com `duplicates`, tratando como reenvio bem-sucedido um evento que **nunca foi
gravado**.

**Por que foi adiado**: o cenário exige um worker comprometido ou defeituoso, e a mitigação primária
já está na fronteira (FR-032, FR-033). Resolver agora acrescentaria comparação de conteúdo no caminho
quente da ingestão, por uma ameaça que a fronteira já cobre em primeira instância. A decisão de adiar
é do responsável pelo produto quando este item for retomado.

**O que precisa acompanhar a entrega quando for retomada**:

- decisão explícita entre **rejeitar com código próprio** (e alertar como evento de segurança) ou
  **aceitar como duplicata**, com o custo de cada uma escrito;
- se for rejeitar, o evento de segurança correspondente — a divergência é sinal, e perdê-la em silêncio
  é o pior desfecho;
- teste que exercite exatamente isso: mesmo `event_id`, `action` ou `params_masked` diferentes;
- nota no ADR-0013, que hoje trata apenas do reenvio idêntico.

---

## B-009 — Redes separadas do compose não bloqueiam alcance por IP — **INCORPORADO AO 1A.2 (BLOQUEADOR)**

**Origem**: validação da Subfase 1.1 do Incremento 1A.2, 2026-08-27 (T105).

**Situação**: **fechado como item de backlog em 2026-08-27**. O responsável pelo produto decidiu **não
adiar** e tratá-lo como **bloqueador da Subfase 1.1**: virou **T187–T189** (Phase 8 de `tasks.md`), com
a decisão registrada em ADR-0010 ("Isolamento de rede: o que o Compose entrega e o que não entrega").
A garantia passa a vir de **política de firewall no host Linux** (nftables/iptables) que nega egress do
worker para PostgreSQL e OpenBao **inclusive por IP**, permite apenas DNS estritamente necessário e
HTTPS para `web:3443`, casa pela **identidade de rede Docker** (nunca por IP estático) e sobrevive a
recriações. O worker não recebe `NET_ADMIN`, não roda como root e não altera a própria política; se a
política não puder ser aplicada, a instalação **não sobe**. **Docker Desktop e OrbStack ficam não
homologados** para esta garantia até passarem no teste por IP. O texto abaixo fica como registro da
medição que motivou a decisão.

**O que está em aberto**: o `docker-compose.yml` põe o worker apenas em `netops-edge`, e PostgreSQL e
OpenBao apenas em `netops-data`. O DNS confirma a separação — de dentro do worker, `postgres` e
`openbao` **não resolvem**. Mas a conexão TCP **por endereço IP** funciona:

```
postgres por IP 10.0.156.3:5432 → CONECTOU
openbao  por IP 10.0.156.2:8200 → CONECTOU
```

Marcar `netops-data` como `internal: true` **não corrigiu** — o alcance por IP permaneceu.

**Por que importa**: o ADR-0010 afirma que a ausência de leitura de segredo pelo worker vale "por
construção, não por política que alguém possa afrouxar". Com o que existe hoje, a afirmação é **forte
demais**: o que a segmentação entrega é a ausência de *nome* e a ausência de *credencial*, não a
ausência de *rota*. Um processo comprometido dentro do worker que conheça o IP e um token válido
alcançaria o cofre. As outras barreiras seguem de pé — sem `BAO_TOKEN` não há autenticação, e sem
`DATABASE_URL` não há conexão útil ao banco — mas elas são exatamente do tipo que o ADR dizia ter
superado.

**Por que foi adiado**: resolver exige decisão sobre o mecanismo, e nenhuma das opções cabe em T105 —
política de firewall no host, `network_mode` restrito, proxy de saída como único caminho, ou mudança do
alvo de isolamento para a plataforma de execução (Kubernetes com NetworkPolicy). É decisão
arquitetural, com ADR próprio.

**O que precisa acompanhar a entrega quando for retomada**:

- decisão do mecanismo, com o custo operacional de cada opção escrito;
- **correção da redação do ADR-0010**, que hoje promete mais do que a implementação entrega — uma
  garantia descrita como mais forte do que é vale menos que uma garantia modesta e verdadeira, porque
  quem lê para de procurar;
- teste que exercite a tentativa por IP, e não apenas por nome: a verificação por DNS passa hoje e
  esconde o furo.

---

## B-010 — `pnpm-lock.yaml` desatualizado quebra `--frozen-lockfile` — **INCORPORADO AO 1A.2**

**Origem**: validação da Subfase 1.1 do Incremento 1A.2, 2026-08-27.

**Situação**: **fechado como item de backlog em 2026-08-27**, por decisão do responsável pelo produto:
corrigir **antes do commit** da Subfase 1.1, como **T190**. `--no-frozen-lockfile` é diagnóstico, não
solução — em CI o congelado é o padrão, e afrouxá-lo permanentemente trocaria instalação reprodutível
por uma que muda sozinha.

**O que está em aberto**: `pnpm install --frozen-lockfile` falha com `ERR_PNPM_OUTDATED_LOCKFILE` — o
lockfile declara `@axe-core/playwright` como devDependency do pacote raiz, e o `package.json` raiz não
a declara. Em CI, `--frozen-lockfile` é o padrão: o passo de instalação do pipeline quebra antes de
qualquer gate rodar.

**Por que foi adiado**: é anterior ao 1A.2 e não tem relação com o worker; corrigir mexe em
`package.json` e no lockfile, fora do escopo da Subfase 1.1. A correção local foi **revertida** para não
misturar escopos no commit.

**O que precisa acompanhar a entrega quando for retomada**: decidir se `@axe-core/playwright` pertence
ao raiz ou a `apps/web` — T179 usa `axe` nas telas novas —, regravar o lockfile, e confirmar que
`pnpm install --frozen-lockfile` passa em ambiente limpo.

---

## B-008 — Semente de demonstração inexistente

**Origem**: reconciliação do 1A.1, 2026-08-27 · **Decisão**: remover o script quebrado agora,
reavaliar a semente quando houver demanda

`apps/web/package.json` publicava `seed:demo` apontando para `db/seed-demo.ts`, e o quickstart do 1A.1
mandava executá-lo como segundo passo da instalação. **O arquivo nunca existiu** — nem esse caminho,
nem qualquer outro no repositório. Quem seguiu o quickstart à risca parou no passo 2.

O script foi removido em vez de implementado porque uma semente de demonstração com "usuários nos
cinco perfis" precisa de credencial para cada um, e segredo em seed é proibido mesmo sendo sintético.
Fazê-la direito exige gerar as senhas em execução e entregá-las por fora — decisão de produto, não de
reconciliação. O quickstart passou a apontar para `db/maintenance/administer_organization.sql`, que
provisiona a organização inicial e o primeiro administrador de verdade.

**O que precisa acompanhar a entrega quando for retomada**:

- decisão sobre como as credenciais da semente chegam a quem instala, sem passar por arquivo versionado;
- confirmação de que a varredura de segredos cobre o novo caminho antes de ele existir;
- se a semente cria dados nas duas organizações do teste de isolamento, ou em uma terceira descartável.

---

## B-009 — `PUT /api/users/{id}/membership` publicado, `PUT /api/users` implementado

**Origem**: reconciliação do 1A.1, 2026-08-27 · **Estado**: **RESOLVIDO** na mesma reconciliação, por
decisão do responsável pelo produto (2026-08-27): alinhar o código ao contrato

`contracts/product-api-v1.yaml` publicava a atribuição de perfil em `PUT /api/users/{id}/membership`,
com o usuário no caminho. A implementação estava em `PUT /api/users`, com `userId` no corpo. A
funcionalidade existia, era autorizada por `membership.assign` / `membership.revoke` e era auditada —
o que divergia era o **endereço**. Não era rota morta no sentido do ADR-0009 (a célula existe e é
exercida), mas era contrato descrevendo superfície que o servidor não atendia: um cliente escrito a
partir do YAML publicado recebia 404.

**O que foi feito**: a rota canônica passou a existir em
`apps/web/app/api/users/[id]/membership/route.ts` e o `PUT` de `/api/users` foi **removido**, sem
substituto de compatibilidade. A busca por consumidores encontrou apenas os testes de integração
deste repositório — nenhum cliente externo, nenhum uso no e2e —, e manter duas portas para a mesma
operação dobraria a superfície de autorização a auditar em troca de compatibilidade que ninguém pediu.

**O que permanece em aberto**: nada do gate de endereço. Em 2026-09-28 o teste
`apps/web/tests/contract/openapi-route-parity.spec.ts` exige `route.ts` para cada
caminho `/api` dos contratos publicados. A lacuna que ele encontrou —
`GET /api/automacao/catalogo/playbooks/{id}` no v2 sem arquivo — foi implementada
na mesma data, com a permissão `automation.catalog.read` e 404
`playbook_nao_catalogado` quando a RLS não devolve a linha.

---

## B-011 — A escuta mTLS `web:3443` não é exercida ponta a ponta

**Origem**: implementação de T146 (US2), 2026-08-29 · **Estado**: **RESOLVIDO** em 2026-08-29, por
determinação do responsável pelo produto na mesma data

`apps/web/server-mtls.mjs` sobe a escuta interna, exige certificado de cliente
(`requestCert` + `rejectUnauthorized`, TLS 1.3), extrai o DN e a impressão do **socket** e descarta
cabeçalhos de identidade. A rota `app/api/internal/audit-ingest/route.ts` consome a identidade por um
símbolo que não trafega em HTTP.

O que **não** foi provado: um worker real abrindo conexão para `web:3443` e sendo aceito ou recusado
pelo handshake. Os dez casos de `tests/integration/ingest-integrity-conflict.spec.ts` anexam a
identidade diretamente ao `Request` — provam a **rota**, não o **canal**. `mtls-negative.spec.ts`
prova o canal na direção oposta (aplicação → worker), com o servidor do worker.

**Por que foi adiado**: exercitar o canal nesta direção exige subir a imagem `web` com Next
construído dentro do teste, e o tempo de build coloca a suíte de integração em outra ordem de
grandeza. A alternativa — subir só o `server-mtls.mjs` com um manipulador falso — provaria o TLS mas
não a rota, que é exatamente o que já está provado pelo outro lado.

**O que foi feito**: `deploy/compose/tests/test_mtls_e2e.sh` — **12 casos** contra o Compose real da
VM Linux homologada, sem dublê: contêineres reais, redes reais do projeto, certificados de
`pki/issue.sh` e a mesma imagem do worker que a instalação usa. Resultado de 2026-08-29:
**12 casos, 0 falhas**.

**Três defeitos que só esta validação encontrava** — cada um passava por toda a suíte anterior:

1. **A identidade não chegava à rota.** O servidor anexava o certificado ao `IncomingMessage` do
   Node; a rota recebe um `Request` da Web API que o Next constrói. Objetos diferentes: o worker
   legítimo recebia `401 canal_nao_autenticado`. Passou a atravessar um **tíquete** de uso único,
   guardado em registro do processo, com o cabeçalho do cliente apagado antes de escrever o nosso.
2. **A RLS impedia o evento de sistema.** `audit_scope` (0003) exigia `org_id = current_org()` nas
   duas metades, e com `org_id` nulo a comparação nunca é verdadeira: o papel da aplicação **não
   conseguia gravar** recusa de identidade nem conflito de integridade — `500`, com
   `new row violates row-level security policy` no log. Os testes da US2 não pegaram porque gravavam
   pelo papel **dono**, que não é submetido à política. Corrigido em `0015_audit_system_scope.sql`.
3. **A forma do DN divergia.** `openssl -nameopt RFC2253` produz `CN=worker,OU=Servico,O=NetOps`; o
   `X509Certificate` do Node produz `O=NetOps\nOU=Servico\nCN=worker`. Comparação literal contra
   `service_identity` recusaria certificado válido dizendo `identidade_desconhecida`. Era o risco
   anotado em T131 desde 2026-08-28 — agora medido, e fechado em `lib/identity/dn.mjs`.

Além deles, `pki/issue.sh` deixava `app.key` com dono do host: a escuta interna morria com `EACCES`
na subida. O mesmo modo de falha do worker, no outro serviço, latente porque ninguém lia a chave.

---

## B-012 — `ruff` e `mypy` do worker sem execução local, e 18 problemas abertos

**Origem**: validação da US2 na VM, 2026-08-29 · **Estado**: **RESOLVIDO** em 2026-08-29

**Correção de um erro do registro original**: a primeira redação deste item afirmava que "nenhum gate
executa `ruff`". Estava errado — `.github/workflows/ci.yml` já rodava `ruff check .` e `python -m mypy`
em `apps/worker` desde a criação do arquivo. O que **de fato** faltava era a execução local: os
comandos viviam só no workflow, e rodá-los na máquina dependia de lembrar da `working-directory`
correta — `ruff.toml` e o `files` do `[tool.mypy]` são relativos ao diretório de trabalho, então
rodados da raiz acusam erros que não existem e escondem os que existem.

**O que foi feito**:

- **18 problemas de `ruff` corrigidos** (eram 18, não 16 — a contagem anterior excluía por engano os
  de `netops_worker/`): `ClaimInvalida` → `ClaimInvalidaError`, `EstadoTempo` passou a `StrEnum`
  (`UP042`), importação morta em `server.py`, `l` como nome de variável, linhas longas e ordenação de
  importações.
- **`mypy --strict` limpo**: eram **94** erros em 10 arquivos, quase todos anotação ausente em teste.
  Corrigidos por anotação real, nunca por `type: ignore`. `explicit_package_bases` entrou no
  `pyproject.toml` porque `tests/` não é pacote e o mypy via `conftest` e `tests.conftest` como dois
  módulos, parando antes de verificar qualquer coisa.
- **`apps/worker/gates.sh`** roda os três na ordem em que vale a pena falhar, e `pnpm worker:gates`
  o expõe da raiz. A tabela de gates do `CLAUDE.md` passou a apontar para ele.
- **Nenhuma regra afrouxada, nenhum `noqa` novo sem motivo escrito.** Os três `noqa` de `subprocess`
  sumiram junto com o subprocesso: o teste passou a reaproveitar a PKI efêmera do `conftest`, que é o
  mesmo material que o servidor do worker usa.

---

## B-013 — Linha da trilha com organização e sem ambiente fica invisível para sempre

**Origem**: migração 0015, durante B-011, 2026-08-29 · **Estado**: **RESOLVIDO** em 2026-08-29, por
determinação do responsável pelo produto na mesma data

`audit_log` aceita `org_id` preenchido com `environment_id` nulo. A política `audit_scope` compara
`environment_id = current_env()`, e com nulo a comparação nunca é verdadeira: a linha existe, não é
de sistema (que exige os dois nulos) e **nenhuma sessão a enxerga**. Numa trilha somente-adição, é o
pior tipo de defeito — o registro está lá, e ninguém consegue lê-lo.

A tabela `alert` (0013) já resolve isso com `CHECK ((org_id IS NULL) = (environment_id IS NULL))`.

**Por que foi adiado**: a restrição foi escrita e aplicada na 0015, e **nove casos de integração
anteriores a esta entrega** passaram a falhar — todos gravam a trilha informando só `org_id`
(`audit-event-id.spec.ts` e `ingest-idempotency.spec.ts`). Ampliar a migração para arrumar isso
misturaria a mudança que a US2 exige com uma correção vizinha de escopo diferente, no mesmo ato.

**O que foi feito**: `db/migrations/0016_audit_escopo_coerente.sql` transforma o par em invariante do
**banco** — `CHECK ((org_id IS NULL) = (environment_id IS NULL))`, válida para todo papel, inclusive
o dono. A validação **não** ficou na aplicação: `recordAudit` protegeria só quem passa por
`recordAudit`, e a trilha é escrita também por script administrativo, por migração e por caminho que
ninguém escreveu ainda — é o caminho não previsto que produz a linha órfã.

A migração **verifica antes de aplicar**: se já houver linha em meio escopo, ela para com uma
mensagem que nomeia a contagem e entrega a consulta de diagnóstico. Sem isso, o `ALTER TABLE`
reprovaria com "violated by some row", que não diz quais linhas nem o que fazer — e a trilha é
somente-adição, então não existe `UPDATE` que conserte: a decisão passa a ser administrativa, sob
papel separado, fora da aplicação.

`tests/integration/audit-escopo-coerente.spec.ts` — 10 casos, pelos **dois papéis**: uma restrição
que só o papel da aplicação respeita não é invariante do banco, é convenção com sorte. Cobre par
completo aceito, os dois nulos aceitos, organização sem ambiente e ambiente sem organização
recusados, `recordAudit` e `recordSystemAudit` inalterados, e a recusa da própria migração sobre uma
trilha que já tenha meio escopo.

**Duas fixtures anteriores corrigidas** (`audit-event-id.spec.ts` e `ingest-idempotency.spec.ts`):
gravavam informando só `org_id`. Eram nove casos, em dois arquivos.

**Um defeito encontrado no caminho**: `audit-system-scope.spec.ts` fixava o escopo com
`app.org_id` / `app.environment_id`, e os nomes que `current_org()` e `current_env()` leem são
`app.current_org` / `app.current_env`. Nome errado não dá erro — `current_setting(..., true)` devolve
vazio, o escopo fica nulo, e dois casos passavam **por vacuidade**. Só apareceu quando um caso novo
precisou GRAVAR em escopo de tenant. Corrigido nos dois arquivos.

---

## B-014 — Janela de manutenção não é entidade persistida — **RESOLVIDO**

**Origem**: US3, T157/T167, 2026-08-29 · **Estado**: aberto

A ADR-0012 diz que manutenção aprovada é "declarada **antes**, com início, fim e responsável" e
excluída do cálculo de disponibilidade. `calcularDisponibilidade` implementa a exclusão e verifica a
declaração prévia — manutenção declarada depois do início não exclui nada, porque "excluída
retroativamente vira desculpa".

O que **não** existe: onde guardar essas declarações. `data-model.md` do 1A.2 não declara
`maintenance_window`, e criar a entidade é decisão de modelo de dados. Hoje a janela entra como
**parâmetro** da função — o que T167 pede literalmente ("janela como parâmetro"), e o que permite
testar a regra —, mas nenhuma rota registra manutenção, e nenhuma consulta a recupera.

**Consequência prática**: enquanto isso não existir, todo cálculo de disponibilidade em produção
considera zero manutenções, e uma parada planejada conta contra a meta.

**Decisão do responsável pelo produto, 2026-08-29**: **entidade por par, com permissão própria.**

- `maintenance_window` sob **RLS pelo par organização+ambiente**, como toda entidade de tenant.
- Permissão **`maintenance.declare`**, separada de `org.update` — pela mesma razão que
  `webhook.manage` é própria: quem corrige um fuso horário não deve poder apagar indisponibilidade
  da métrica.
- **Declaração prévia imposta pelo BANCO** (`CHECK (declared_at <= starts_at)`), não só pela função
  de cálculo. Invariante que depende de disciplina de quem escreve a consulta não é invariante — é o
  mesmo raciocínio da RLS e da migração 0016.
- Declaração **auditada**, com o responsável.

**O que a implementação precisa trazer**: a entidade em `data-model.md`; a migração; a célula na
matriz de permissão (rota sem célula é rota morta); a rota sob a permissão nova; teste de isolamento
provando que a janela de A não afeta a métrica de B; e a ligação de `calcularDisponibilidade` à
consulta — hoje a função recebe as janelas por parâmetro e continua recebendo, o que muda é quem as
busca.

---

## B-015 — Sem agendador para drenagem e retentativa de webhook — **RESOLVIDO**

**Origem**: US3, T165/T166, 2026-08-29 · **Estado**: aberto

Duas rotinas da US3 precisam rodar sozinhas, e hoje não rodam:

- **`drenarAlertas`** leva à trilha os alertas emitidos enquanto ela estava fora. Está implementada,
  é idempotente e tem teste — mas ninguém a chama fora dos testes.
- **`entregarAlerta`** faz UMA tentativa por chamada, de propósito: o backoff chega a 16 segundos, e
  segurar uma transação de banco por esse tempo é pior do que qualquer coisa que a retentativa
  resolve. Quem deveria reagendar pelo `next_attempt_at` também não existe.

**Por que foi adiado**: um agendador é componente de infraestrutura — processo, disparo, garantia de
execução única entre instâncias — e isso é decisão de arquitetura, não detalhe de implementação.
Escolher `setInterval` no processo do Next agora criaria execução duplicada assim que houvesse duas
instâncias, e o defeito só apareceria no primeiro dia com carga.

**Decisão do responsável pelo produto, 2026-08-29**: **tabela de lease no PostgreSQL.**

- `scheduled_job` com `next_run_at`, `locked_until` e `locked_by`; o trabalho é tomado com
  `SELECT ... FOR UPDATE SKIP LOCKED`.
- **Queda de processo se resolve sozinha**: o lease vence e outra instância assume. Sem intervenção
  manual, e sem o modo de falha em que um travamento eterno para a drenagem em silêncio.
- **Sem componente novo na instalação** — coerente com o adiamento do Redis (ADR-0006), que existe
  justamente para não pagar um quinto componente antes de haver execução a proteger.
- O estado fica **consultável**: o que rodou, quando, e por que atrasou. Um advisory lock daria
  exclusão mútua sem deixar história, e história é o que se procura quando a drenagem atrasa.
- O `next_attempt_at` que `webhook_delivery` já grava encaixa direto como agenda da retentativa.

**O que a implementação precisa trazer**: ADR registrando a decisão; a entidade em `data-model.md` e
a migração; o laço no processo da aplicação; e um teste com **duas instâncias simultâneas** provando
que o mesmo alerta não é drenado duas vezes — a idempotência já protege a trilha, mas não o custo
nem o log.

---

## B-016 — O papel `netops_owner` é SUPERUSUÁRIO no ambiente de teste, e ignora RLS — **RESOLVIDO**

**Origem**: implementação de B-015, 2026-08-30 · **Estado**: aberto

`tests/support/containers.ts` cria o contêiner com `withUsername("netops_owner")`, e o usuário
declarado em `POSTGRES_USER` nasce **superusuário**. Superusuário **ignora RLS por completo** —
inclusive `FORCE ROW LEVEL SECURITY`.

Consequência: todo teste que grava por `h.owner` prova menos do que aparenta. Ele não exercita
política nenhuma, e um caminho que só o papel da aplicação percorre pode estar quebrado sem que a
suíte reclame.

**Não é hipotético.** Foi assim que `drenarAlertas` chegou ao fim da US3 com um defeito: o
`ON CONFLICT` precisa LER para detectar o conflito, a leitura passa pela cláusula `USING` da política
— restrita ao par corrente desde a 0015 —, e evento de sistema não é legível por sessão de tenant. A
drenagem falhava com `new row violates row-level security policy` sob o papel de produção e passava
sob o papel dono. Descoberto ao escrever o teste de duas instâncias concorrentes, que roda por
`h.app`.

É a mesma família do defeito que B-011 encontrou na RLS do escopo de sistema, e a lição se repete:
**um caminho que só falha com o papel de produção não falha em teste nenhum que use outro papel.**

**Por que foi adiado**: trocar o papel do contêiner ou remover o `SUPERUSER` mexe no harness que toda
a suíte usa, e vários testes dependem hoje de gravar fixture sem escopo fixado. É correção de base de
teste, com risco de derrubar dezenas de arquivos de uma vez — merece rodada própria.

**O que foi feito** (2026-08-30, decisão do responsável pelo produto: dois papéis):

- **`0018_papel_administrativo.sql`** — `netops_owner` passa a NOSUPERUSER e **NOBYPASSRLS**, e é o
  papel que os testes usam; `netops_admin` (NOSUPERUSER, **com BYPASSRLS**) provisiona e expurga;
  `netops_app` inalterado. O usuário do contêiner vira `netops_boot`, aplica as migrações e some.
- **A regra do harness ficou escrita**: `admin` arranja fixture, `app` exercita comportamento,
  `owner` prova que a política vale para quem é dono. 51 arquivos convertidos.
- **`h.appUrl`** substitui a montagem da URL por substituição de texto, que virou no-op silenciosa
  quando o usuário do contêiner mudou — e teria feito a aplicação conectar como superusuário.
- **13 casos** em `papeis-do-banco.spec.ts`, incluindo a prova de que o dono é de fato submetido à
  RLS: sem escopo não lê a trilha, e não cria organização.

**O BYPASSRLS de `netops_admin` é a exceção declarada, não um resíduo**: `organization` tem política
`id = current_org()`, e criar uma organização exigiria já estar dentro dela. Provisionar tenant e
varrer ambientes são atos que a RLS não pode permitir por construção. A brecha estaria em a
APLICAÇÃO usar esse papel — e ela não usa.

**O segundo defeito que a correção revelou**: `classificarLote` lia `audit_log` direto e não enxergava
o próprio reenvio em escopo de sistema. Corrigido em `0019_identidade_de_evento.sql`, com função de
superfície mínima — id, hash e versão, nunca conteúdo.

---

## B-017 — A VM de validação tem `netops_owner` como bootstrap do cluster, e ele não pode ser rebaixado

**Origem**: aplicação da 0018 na instalação do Compose, 2026-08-30 · **Estado**: mitigado
(2026-11-29) · Script idempotente `db/maintenance/rebaixar-netops-owner.sh` (backup + papéis
`netops_app`/`netops_admin` NOSUPERUSER; oid 10 permanece bootstrap só no catálogo).
**Não é mais bloqueador de promoção** para instalação interna Renove — serviços nunca usam
`netops_owner` em runtime.

A distinção é operacional e tem razão: **nenhum serviço usa `netops_owner` em tempo de execução.**
`web` conecta como `netops_app`, o expurgo e o provisionamento correm sob `netops_admin`, e as
migrações sob o bootstrap. O papel superusuário existe no cluster e não está no caminho de nenhuma
requisição.

O que ele bloqueia é a **promoção**: uma instalação persistente — piloto ou produção — não pode subir
com um papel que ignora a RLS, porque a garantia de isolamento passa a depender de ninguém usá-lo, e
"ninguém usa" não é propriedade do banco. Ambiente de desenvolvimento e a própria VM de validação
seguem utilizáveis: o que se prova ali é provado pelos papéis certos, e o harness de teste nasce
sempre de volume novo, onde a 0018 se aplica por inteiro.

A migração 0018 (B-016) rebaixa `netops_owner` a NOSUPERUSER/NOBYPASSRLS. Ela funciona em **volume
novo** — é o caso do harness de teste, onde `POSTGRES_USER=netops_boot` — e **não** funciona na
instalação de validação da VM, cujo volume nasceu com `POSTGRES_USER=netops_owner`.

Nesse volume, `netops_owner` é o papel que o `initdb` criou (`oid = 10`), o **bootstrap do cluster**,
e o PostgreSQL recusa removê-lo de SUPERUSER: *"The bootstrap user must have the SUPERUSER
attribute"*. Não há contorno de dentro do banco.

**Consequência enquanto isso valer**: naquela instalação as políticas de RLS **não se aplicam** a
`netops_owner`. Nenhum serviço em execução usa esse papel — `web` conecta como `netops_app`, e
`DATABASE_ADMIN_URL` passou a apontar para `netops_admin` —, mas quem abrir um `psql` com ele enxerga
tudo, e um script administrativo futuro que o use voltaria a provar menos do que aparenta.

**O que foi feito**: a 0018 **para com erro explícito** ao detectar a situação, nomeando a causa e o
caminho. Meia aplicação silenciosa — `netops_admin` criado e `netops_owner` ainda superusuário — seria
o pior desfecho: a instalação pareceria corrigida.

**Decisão de 2026-08-30**: **não recriar o volume agora.** Recriar é operação destrutiva e só
acontece com **backup validado e aprovação explícita** — a restauração precisa ter sido exercitada
antes, senão o plano de recuperação é uma suposição (ver `RECOVERY.md`).

**O que precisa acompanhar a entrega quando for retomada**: backup do banco e do cofre, com
restauração **testada**; recriação do volume com `POSTGRES_USER=netops_boot`; reaplicação das
migrações, que passam a completar a 0018; e a verificação de `pg_roles` mostrando `netops_owner` sem
`rolsuper` e sem `rolbypassrls`. Instalações novas já nascem corretas — `docker-compose.yml` e
`.env.example` foram atualizados, e a 0018 recusa aplicar pela metade.

## B-018 · A política de isolamento do host bloqueia o Incremento 1B — RESOLVIDO

**Origem**: convergência do 1B, 2026-08-30 (T334). **Fechado em 2026-08-30**, com allowlist estática
de CIDR e porta aprovada pelo responsável pelo produto. O texto abaixo fica como registro do que
estava errado; o que foi feito está ao final.

**O que é**: `deploy/host-firewall/netops-isolation.sh` declara `nega-intra` (rejeita todo tráfego
dentro da bridge de borda que não seja `dport 3443`) e `sem-egress` (rejeita toda saída). O 1B exige
duas coisas que essas regras proíbem: o canal interno `web → worker:8443`, e o worker alcançar o
Nautobot/Oxidized do cliente.

**Por que foi adiado**: alterar firewall é mudança material de segurança de rede, e a Constitution
exige decisão explícita antes. A implementação e a validação do 1B foram concluídas sem tocar na
política.

**Por que isso não apareceu em T333**: a chain `DOCKER-USER` está vazia na VM — a política não está
aplicada. A validação ponta a ponta passou, e passou provando o que se propôs a provar (mTLS, claim,
estados, sanitização); ela **não** prova que o incremento funciona com o isolamento ligado, e este
item existe para que essa distinção não se perca.

**O que precisa acompanhar a entrega**: as duas liberações nomeadas, cada uma o mais estreita
possível — porta e destino explícitos, egress restrito aos hosts de `CONNECTOR_ALLOWLIST` — mais um
teste que reprove se a fronteira alargar além disso. Promover o 1B com a política aplicada e sem essas
regras deixa o produto inoperante; aplicá-las sem o teste troca uma fronteira medida por uma
declarada.

### Como foi fechado (T334)

- `deploy/host-firewall/connector-allowlist.conf` — allowlist **estática e administrativa** do host,
  em `dns <ip>` e `destino <cidr> <porta>`. Nasce vazia: sem entradas, o worker não alcança destino
  nenhum. Curinga (`0.0.0.0/0`) faz a aplicação da política **recusar**, em vez de aplicar uma
  política que finge restringir.
- A política deixou de liberar a porta 53 para qualquer destino — só os resolvedores declarados.
- `permite-worker` abre `web → worker:8443`, o canal por onde a credencial viaja.
- **Um segundo buraco apareceu no caminho e foi fechado junto**: `DOCKER-USER` é consultada no
  FORWARD, e FORWARD só vê o que o host **roteia**. Tráfego de contêiner para endereço do próprio
  host é INPUT. De 2026-08-27 a 2026-08-30 a política prometia "nenhuma saída" e o worker alcançava
  **qualquer serviço escutando no host** — medido em `172.31.241.1:22` e `10.0.2.10:22`, ambos
  CONECTOU. A política passou a viver também no INPUT, com as mesmas três decisões.
- 22 casos em `deploy/host-firewall/tests/test_isolation.sh`, com a política **aplicada**.

### O que continua valendo depois disto

A allowlist do host e `CONNECTOR_ALLOWLIST` da aplicação são **duas camadas com perguntas
diferentes**: a primeira decide se o pacote sai, a segunda se o segredo é resolvido. Nenhuma cobre a
outra, e manter as duas em dia é trabalho de operação. Divergência entre elas aparece como conector
que resolve e não conecta — `indisponivel`, no painel.

## B-019 · A aplicação alcança serviços do host pela bridge de DADOS

**Origem**: T334, ao instrumentar o alcance da política de `INPUT` (2026-08-31, ADR-0018).
**Estado**: fechado no lab `.82` (2026-11-29, T760–T763).

**O que é**: a regra de `INPUT` casa por `-i netops-edge0`. O contêiner `web` está em **duas**
bridges, e pela de dados (`netops-data0`) ela não vale. Medido: `10.240.0.1:22` responde
`CONECTOU` a partir do `web`.

**Por que foi adiado**: a decisão aprovada em 2026-08-31 trata do egress do **worker**, e o worker
tem uma única interface — a de borda —, então o caminho dele está inteiramente coberto. Estender a
regra à bridge de dados é outra mudança de segurança do host, com outro alcance: `netops-data0`
carrega o tráfego da aplicação para o PostgreSQL e o OpenBao, e uma regra larga demais ali derruba a
plataforma inteira. Ampliar por conta própria seria exatamente o que a revisão desta entrega
apontou.

**Risco enquanto aberto**: menor que o do worker, e é bom dizer por quê em vez de só classificar. A
aplicação já alcança o banco e o cofre por desenho — ela não é o componente cuja razão de existir é
não alcançar nada. Ainda assim, um defeito na aplicação hoje tem um caminho para serviços do host
que ninguém decidiu conceder.

**O que precisa acompanhar a entrega**: regra equivalente em `-i netops-data0`, com a allowlist do
host valendo igualmente, **mais** casos de regressão provando que PostgreSQL e OpenBao continuam
alcançáveis pela aplicação — sem eles, a plataforma para e o sintoma aparece longe da causa.

**Nota T760/T761 (2026-11-29)**: patch `INPUT -i netops-data0` aplicado em lab `.82` com confirmação
PM; evidência `docs/ops/evidence/nftables-data0-20261129.md`. B-019 fechado no lab.

## B-020 · `test_isolation.sh` fora do orquestrador Inc 3A

**Origem**: revisão de merge readiness Inc 3A (2026-09-02); gate T533–T537 em
`deploy/compose/tests/run-inc3a-validation-gates.sh`.

**O que é**: o runner isolado `run-inc3a-validation-gates.sh` cobre T533 via
`validar-reconciliacao-nautobot.sh` (inclui `netops-isolation.sh` apply/remove para allowlist Inc
3A), mas **não** invoca o gate nomeado `deploy/host-firewall/tests/test_isolation.sh` que o
`CLAUDE.md` lista para validação de rede na VM.

**Decisão (2026-09-02)**: não expandir o orquestrador Inc 3A neste marco — evidência VM T533–T537 já
registrada; evitar duplicar execução de firewall no mesmo pipeline enquanto o escopo do runner está
fechado.

**O que precisa acompanhar a entrega**: decidir se `test_isolation.sh` entra como passo explícito no
CI/noturno Inc 3A (após T533 ou em job separado), com allowlist `allowlist-validacao-inc3a.conf` e
documentação de pré-requisito `sudo` na VM; ou se permanece gate manual fora do runner isolado.

## B-021 · Eval Likert Copiloto no gate noturno

**Origem**: planejamento Incremento 4 (2026-09-02); SC-005 spec 004.

**O que é**: critério de sucesso SC-005 exige avaliação humana Likert (≥ 80% útil) em piloto; checklist
`quality.md` propõe gate noturno opcional — ainda sem script orquestrador.

**Decisão (2026-09-02)**: fora do marco Inc 4 inicial; eval manual via `quickstart.md` na convergência.

**O que precisa acompanhar a entrega**: dataset fixo de perguntas pt-BR + rubrica; integração opcional
em CI após gateway mock estável (T631).

## B-022 · Retenção Copiloto configurável por organização

**Origem**: decisão PM Incremento 4 (2026-09-02); spec 004 FR-013.

**O que é**: MVP fixa TTL de conversas/mensagens Copiloto em **90 dias** com purge automatizado
auditado. Produto prevê política por organização (dias, opt-out parcial) após piloto.

**Decisão (2026-09-02)**: fora do MVP Inc 4; implementar apenas TTL fixo 90d + job + evento
`copilot.retention.purge` (T637).

**O que precisa acompanhar a entrega**: coluna ou tabela de política org; UI admin; runbook de
override; alinhamento com retenção de auditoria global.

## B-023 · Simetria 4-olhos em `rejectPlan` (auto-reprovação) — **RESOLVIDO** (2026-09-10)

**Origem**: Corte A T863/T864 · revisão de segurança · **Aberto em**: 2026-09-08  
**Resolvido em**: 2026-09-10

`rejectPlan` agora aplica a mesma regra de segregação de `approvePlan`:
`created_by === actorId` recusa a reprovação, registra `automation.plan.auto_approve_denied`
com `reason: "solicitante_e_reprovador"` na mesma transação (fail-closed),
e devolve `{ denied: true }`. A rota `/reprovar` retorna 403 `auto_aprovacao_negada`.
Testes unitários cobrem: solicitante recusado com evento auditado; outro gestor aprova;
plano inexistente retorna 404.

> Histórico: aberto em 2026-09-08; assimetria com `approvePlan` resolvida em 2026-09-10.

## B-024 · Assert runtime `preview_hash` ≡ `hashPreview(diff_lines)` — **RESOLVIDO** (2026-09-10)

**Origem**: Corte A T864 · revisão de segurança · **Aberto em**: 2026-09-08  
**Resolvido em**: 2026-09-10

`assertPreviewHash` em `plans.ts` recalcula `hashPreview(buildPreview(plan.plan_structured))`
e compara com o `preview_hash` persistido antes de `submitPlan`, `approvePlan` e `rejectPlan`.
Se divergir: `DomainError(409, "preview_hash_divergente")` — sem mutação de estado.
Código `preview_hash_divergente` adicionado ao enum `ErrorResponse` do contrato OpenAPI.
Testes unitários cobrem: hash coerente passa (submit/approve); hash adulterado falha (submit/approve/reject).

> Histórico: aberto em 2026-09-08; assert implementado em 2026-09-10.

---

## Classificação e roadmap — 2026-09-06

> Adicionado em revisão de Bloco 3 (2026-09-06). Não altera o sentido de nenhum item anterior.
> Detalhe completo em `docs/tmp/roadmap-classificacao-20260906.md`.

### Bloqueadores de produção

| Item | Motivo |
|------|--------|
| **B-013** | `audit_log` com `org_id` e sem `env_id` invisível para sempre — falha silenciosa na trilha. |

> **2026-11-29 (dono)**: T639 / T781 / B-017-W5 **deixam de ser bloqueadores** para instalação
> interna Renove. LLM via chave de ambiente; drill restore já `pass`; B-017 mitigado por
> `db/maintenance/rebaixar-netops-owner.sh`.

### MVP (antes de release)

B-003 (auditoria escopo de sistema), B-006 (`org.update` sem rota — criar rota ou retirar da matriz
com ADR), T783–T785 (convergência 0041; T782 E2E já verde).

### Pós-MVP

B-001, B-019/W6 (bloqueado + ≠ dia de W5 + confirmação PM separada), B-020, B-021, B-022,
T634–T636 (copiloto pós-piloto).

### Dívida técnica

ADR-0010 redação excessivamente forte vs. implementação real, B-008 (semente demo ausente),
`test_isolation.sh` sem integração formal no CI.

**Corte A — timeout `afterAll` em testes de isolamento/RLS**: `automacao-isolation.spec.ts` e
`automacao-rls.spec.ts` usam `afterAll` com `timeout: 600_000` copiado do `beforeAll`; o cleanup
real (derrubar harness) leva segundos. Candidato a alinhar a `60_000` em tarefa futura para evitar
CI travado silenciosamente se o hook gaguejar.

### Decisões necessárias do PM (resumo)

| Letra | Decisão | Urgência |
|-------|---------|----------|
| C | Confirmar W6 (≠ dia de W5) | Média — fecha B-019 |
| D | Modelo B-013: `env_id` ausente na trilha (org_id nulo vs. org técnica reservada) | Alta — produção |
| E | B-006: criar rota `org.update` completa ou retirar da matriz com ADR | Média |
| F | B-003: escopo de sistema na trilha antes de release (compliance?) | Alta se requisito |
| H | T785: adendo FR-006/D2 — **feito** (spec 1A.1 + contratos) | — |

> A/B/G (T781, W5/B-017, DPA LLM) **encerradas** em 2026-11-29 para escopo interno Renove.

---

## Incremento 5 / Corte A — Automação Governada por IA

**Origem**: `specs/0042-automacao-governada-corte-a/` · **Registrado em**: 2026-09-06
**Status**: **Corte A implementado** — artefatos aprovados pelo PM Ricardo (2026-09-06);
implementação concluída (W1–W4, 2026-09-07/09); gates locais verdes (unidade, contrato, lint,
tipos, rastreabilidade). Runbook operacional em `docs/runbooks/automacao-governada-corte-a.md`.

### O que está implementado (Corte A)

Pipeline de governança de automação sem execução real: intenção NL → contexto autorizado →
impacto → conflitos → plano estruturado → preview operacional → aprovação → auditoria fail-closed.
Migrações 0035–0037; API `/api/automacao/planos`; UI `planos-ui.tsx`; piso 90% em vitest.config.ts.

### Pacotes de implementação (W1–W4)

| Pacote | Foco | Pré-requisito |
|--------|------|--------------|
| W1 | Modelo de dados, migrações, contratos, RBAC | Decisões PM ✓ |
| W2 | Proposta, análise, detecção de conflito, preview | W1 |
| W3 | Aprovação, reprovação, expiração 48h | W2 |
| W4 | Gates locais, rastreabilidade, cobertura 90% | W1–W3 |

### O que acompanha a entrega em W1

- Trigger/constraint de imutabilidade de `plan_structured` (D-5-07)
- Permissões `automation.plan.*` declaradas em `lib/rbac/` com papéis 1A.1
- RLS para `automation_plan` por par org+ambiente
- Piso 90% declarado em `vitest.config.ts` antes de W4

### Restrições absolutas (Corte A)

- Sem AWX, sem execução em equipamento, sem LLM real, sem tool-use livre
- Sem autoaprovação em qualquer ambiente (D-5-04)
- Sem config bruta no preview (D-5-05)
- Worker Python sem acesso a `automation_plan*` (ADR-0010)

### Referências

- Spec: `specs/0042-automacao-governada-corte-a/spec.md`
- ADR-0028: `docs/adr/0028-automacao-pipeline-interno.md` (Aprovado)
- Pré-requisito: Incremento 4.1 integrado em `main`
- Evidência gates VM (carga baixa): `docs/reports/2026-09-11-pos-stop-orfaos-gates.md`
- Fechamento + plano Corte B: `docs/reports/2026-09-11-corte-a-fechamento-corte-b-plano.md`

---

## Incremento 5 / Corte B — Automação Governada (execução) — **IMPLEMENTADO (mock)**

**Origem**: `specs/0043-automacao-governada-corte-b/` · **Atualizado em**: 2026-09-13  
**Status**: D-5-B-01…10 e ADRs 0029–0032 **aprovados**. W5–W8-CorteB **entregues** em `main`
(`v5-automacao-governada-mock`). Motor AWX via **mock HTTP**; sem Compose AWX.

Piloto de escrita: `cisco_ios_xe`+`vlan`; `fortios`+`firewall_policy`. Timeout 30 min; evidência 90 dias.

### Referências Corte B

- Spec / plan / tasks / matriz: `specs/0043-automacao-governada-corte-b/`
- ADRs: `docs/adr/0029`…`0032` (Aprovados)
- Plano final: `docs/reports/2026-09-11-corte-b-plano-final-pos-d5b.md`
- Próximo marco: Incremento 6 / `0044-automacao-governada-awx-real`

---

## Incremento 6 / AWX Real (laboratório) — **APROVADO — W1–W2 EM IMPLEMENTAÇÃO**

**Origem**: `specs/0044-automacao-governada-awx-real/` · **Aberto em**: 2026-09-13  
**Branch**: `feature/awx-real-execucao-governada`  
**Status**: spec/plan/contratos v1.0. ADRs 0033–0036 **✅ Aprovadas** (PM Ricardo,
2026-09-13). D-6-01…12 **✅ Aprovadas** (todas **A**). T1018 **autorizado** — W1-AwxReal e
W2-AwxReal liberados para implementação. Firewall (D-6-08) segue exigindo autorização
**nomeada** separada antes de `nftables`.

Objetivo: AWX dedicado por instalação, inventário e playbooks homologados, launch real
após as guardas do Corte B, callback mTLS, rollback catalogado — **só simuladores**.
Sem equipamento de produção, sem credencial real de cliente, sem W5/W6 do Inc 4.1.
Pin de imagem aprovado (D-6-12 **A**): `netops/awx-lab-api:0.1.0` (ADR-0033).

### Referências 0044

- Spec / plan / tasks / matriz v3: `specs/0044-automacao-governada-awx-real/`
- ADRs aprovadas: `docs/adr/0033`…`0036`
- Relatório W0: `docs/reports/2026-09-13-awx-real-planejamento.md`

### B-029 · Hardware real / bancada após o laboratório

**Origem**: Incremento 6 / 0044 · **Aberto em**: 2026-09-13 · **Decisão original**: adiar
(D-6-09 **A — Aprovada**, PM Ricardo, 2026-09-13)

**Atualização 2026-09-15**: conversa de abertura formalizada no Incremento **0045** /
ADR-**0037** (bancada RouterOS lab, `lab_class=lab_routeros_vlan`). Escrita na RB5009
ainda exige alvo **declarado como lab** sob Autonomia de Laboratório; nftables / allowlist
temporários no lab sob a mesma política (CIDR amplo / produção fora). Produção continua fora.

**Atualização 2026-09-17**: Fase B **leitura** (SC-134-R) autorizada (D-B-01…10; letras **A**
salvo D-B-06 **B**). Escrita (SC-134 / T1241) exige SC-134-R verde + sessão **escrita** distinta
(coberta pela Autonomia de Laboratório). Credencial RO **retida** até o fim do piloto (D-B-09 **A**).

Quando o piloto HW de **escrita** for executado, a entrega precisa incluir: SC-134-R prévio,
credenciais só no OpenBao, evidência SC-134 (3 idas + 1 rollback), pré-check web+playbook,
allowlist mínima + trap, e **não** CIDR amplo.

### B-031 · Piloto lab RouterOS VLAN (0045) — W0–W4-A ✅ / W4-B READ ✅ / W4-C prep ✅ · SC-134 lab sob Autonomia

**Origem**: Incremento 7 / 0045 · **Aberto em**: 2026-09-15 · **Status**: W0–W3 + W4-A (SC-133)
feitos; W4-B READ live ✅ (SC-134-R evidência 2026-09-18); **W4-C prep** commitada — ver
`docs/reports/2026-09-17-w4c-plano-pos-sc134r.md` e roadmap
`docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md`.  
**Atualização 2026-09-18 (política):** **Autonomia de Laboratório** — D-C-01/02/03/04/06/07
**autorizados no lab**; SC-134 **executável** com guardas técnicos (esta entrega de política
**não** executa I/O WRITE). T1271 YAML HW + hashes versionados; T1265 código feito.

Pacote em `specs/0045-piloto-lab-routeros-vlan/` + ADRs 0037/0038/0039. Emenda ADR-0037 Fase B
(SC-134-R) ✅. GETs bridge/port/vlan no worker conforme D-C-05 **A**. nftables dual =
`sc134-allowlist-dual-vm-proposta.md` — apply temporário + trap na sessão lab.

**Próximo operacional**: T1258 WRITE → dual-allowlist apply+trap → sessão T1265 API → **T1261**
3+1 → encerramento (**B-037**) → CML/Forti lab (**B-038** sob Autonomia).
Priorização: `docs/reports/2026-09-18-backlog-priorizado-pos-w4c.md`.

**Atualização 2026-09-17**: stack local pronta; alias RO (B-032) resolvido na trilha SC-134-R.
Hardening lab registrado em **B-033** (bootstrap file / OpenBao -dev logs / bind `:3000`).

### B-032 · T1250/T1251 live SC-134-R — alias RO + stack devices

**Origem**: Incremento 7 / 0045 · W4-B · **Aberto em**: 2026-09-17  
**Atualização 2026-09-17 (tarde)**: stack Compose **pronta** em `lab-a` (health/login/OpenBao).
**Bloqueio restante**: cadastro **manual** do alias RO no OpenBao desta instalação (operador);
roteiros em `docs/runbooks/fase-b-cadastro-alias-ro.md` e
`docs/runbooks/fase-b-validacao-leitura-t1250-t1251.md`. Sem T1250/T1251 até o alias existir.

### B-033 · Hardening lab `lab-a` (Fase B) — segredo bootstrap + OpenBao -dev + bind web

**Origem**: pipeline prep 2026-09-17 · **Classificação**: hardening lab `.82`

| Risco | Evidência (sem valores) | Estado / ação |
|-------|-------------------------|---------------|
| Web `0.0.0.0:3000` | bind aberto na LAN | **Mitigado 2026-09-17**: Compose `127.0.0.1:3000:3000`; túnel SSH no runbook de acesso |
| Arquivo bootstrap admin em `$HOME` mode 600 | existe; fora do git; basename no `.gitignore` | **Plano** `docs/runbooks/bootstrap-secret-rotacao-deva.md` — rotação/remoção **só** com auth PM (não executada) |
| OpenBao `-dev` imprime Root Token em `docker logs` | WARN confirmado | Pendente: restringir leitura de logs; não promover `-dev` |

**Proibido sem auth**: ler/exibir/copiar o arquivo bootstrap; dump de logs OpenBao com token.

### B-034 · Auth REST RouterOS = `https_basic` (não Bearer `api_token`)

**Origem**: revisão doc oficial MikroTik 2026-09-18 · Fase B / SC-134-R · **Implementado (código)** —
gates `.82`/`.80`/`.81` verdes (2026-09-18); **T1255** (docs/`https_basic`) feito.
**Decisão**: REST RouterOS autentica com **HTTP Basic Auth** (usuário/senha de console), não
`Authorization: Bearer`. Rastreio: `specs/0045-piloto-lab-routeros-vlan/correcao-auth-rest-https-basic.md`;
emenda ADR-0038 (2026-09-18); migração `0046_routeros_https_basic.sql`; worker/UI/catálogo alinhados.

**Pendente**: **T1250** continua **bloqueado** até operador cadastrar alias RO `https_basic` (sem I/O
RB5009 nesta entrega). **T1256** feito 2026-09-18 em `lab-a` (.82): `0046` via migrador oficial;
catálogo RouterOS `https_basic`+443; hashes/playbooks v1+v2 homologados; auditoria sanitizada.
Integração/`coverage:gate` já validados em `.80` nesta sessão.

**Proibido**: cadastrar credencial real ou conectar RB5009 sem autorização nomeada da sessão.

### B-035 · `automation.catalog.publish` vs CHECK de `audit_log` — **RESOLVIDO** (2026-09-18)

**Origem**: T1256 / homologação RouterOS em `lab-a` (.82) · **Aberto em**: 2026-09-18 ·
**Resolvido**: trilha alinhada a past-tense; bake de `0046` na imagem web.

`homologarPlaybook` grava `action = 'automation.catalog.published'` (admitido pelo CHECK
`audit_log_automation_action_check`). A permissão RBAC da rota permanece
`automation.catalog.publish` (`authorize` + matriz). Allowlist de `published` inclui
`content_hash` / `idempotente` (metadados públicos). Gate no `web.Dockerfile`:
`test -f db/migrations/0046_routeros_https_basic.sql` no build/run.

### B-036 · UI `/destinos` sem remoção (só cadastro) — **RESOLVIDO** (2026-09-18)

**Origem**: correção SC-134-R destino tenant em `lab-a` (.82) · **Aberto em**: 2026-09-18 ·
**Resolvido**: remoção por linha com diálogo nativo (`DestinosTabela`), gated por `podeGerir`
(`destination.manage`), `DELETE /api/authorized-destinations?id=` + `router.refresh()`; auditoria
permanece na API (`destination.delete`, redact em `lib/audit/redact.ts`).

Artefatos: `apps/web/app/(org)/destinos/destinos-tabela.tsx`, `page.tsx`;
testes `tests/unit/credenciais-destinos-ui.spec.ts`, `tests/e2e/credenciais-destinos.spec.ts`
(create + delete + axe) — **E2E verde em `.82` 2026-09-18** (T1259).

RCA readiness: `docs/reports/2026-09-18-rca-api-health-e2e-3100.md` (exigia `web build` antes do Playwright).

### B-037 · Encerramento piloto RouterOS (0045) — **plataforma feito** (2026-09-20)

**Origem**: roadmap pós-SC-134 · **Aberto em**: 2026-09-18 · **Fechado plataforma**: 2026-09-20  
**Auth**: PM Ricardo — ciclo autônomo pós merge local `48384e8`.

**Feito**: trap tags `netops-sc134*` = 0; sessão T1265 já revogada; revoke alias WRITE
`rb5009-lab-write` (status `revogada` + audit `credential.revoke`); device permanece na RO
`b5009-lab-ro` (retenção deliberada do cadastro); evidência
`docs/ops/evidence/piloto-routeros-encerramento-20260920.md`.

**Residual E3**: **PENDING_OFFLINE** (2026-09-21) — ver B-037-E3. Revoke OpenBao/PG **não**
prova remoção da conta WRITE no equipamento.
Nota: metadata OpenBao ausente pós-reinício do serviço — reseed RO só se leitura lab for retomada.

Plano histórico: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md`.

### B-037-E3 · Remoção offline usuários REST RouterOS (D-B-10) — **PENDING_OFFLINE** (2026-09-21)

**Origem**: residual B-037 · **Aberto em**: 2026-09-20 · **Reconciliado**: 2026-09-21  
**Status**: `PENDING_OFFLINE` (aguarda operador bancada; sem I/O NetOps/AWX).  
**Evidência**: `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md`  
O `pass` registrado em `93959ff` foi **retratado**: não havia prova factual de remoção/desativação
da conta WRITE **no equipamento** (revoke cofre/PG não basta). RO permanece intacta.

### B-044 · SC-134 sessão escrita com `device_id` nulo vs baseline T1285

**Origem**: revisão segurança Agente D (ciclo F1 2026-09-21) · **Aberto em**: 2026-09-21  
**Atualizado**: 2026-09-25 · **Status**: **remediado em código** (SC-134 + **B-044-F2** sessões F2) —
WRITE RouterOS permanece **revogada**; remediação **não** reabre SC-134 live nem I/O `.86`.  
**Achado**: `criarSessaoEscritaSc134` / `carregarSessaoEscritaAtiva` (e análogo F2 CML/Forti)
permitiam sessão “global” (`device_id` omitido) que autorizava HW lab **sem** amarração ao device.  
**Não** era cross-tenant; ainda exigia RBAC `automation.window.manage` + janela + plano.  
**Remediação aplicada**:
- create: `device_id` **obrigatório** (API Zod + domínio + OpenAPI v3) — SC-134 e F2 CML/Forti;
- live match: só `device_id = :uuid` — sessões históricas com `device_id` nulo **não**
  autorizam HW (sem reescrever linhas; coluna permanece nullable para histórico);
- baseline T1285 continua obrigatória quando binding é HW RouterOS VLAN (SC-134).
**Evidência**: `docs/ops/evidence/b044-sc134-device-id-fail-closed-20260925.md` ·
`docs/ops/evidence/b044-f2-device-id-fail-closed-20260925.md`  
**Residual EXTERNAL**: WRITE RouterOS offline (B-037-E3); sem live SC-134 nesta entrega;
coluna `device_id` nullable no PG (histórico) — NOT NULL exigiria migration explícita +
inventário de nulos (decisão futura, não bloqueante).

### B-038 · Pilotos futuros CML (`.85`) e FortiGate-VM (`.86`)

**Origem**: roadmap pós-encerramento 0045 · **Aberto em**: 2026-09-18 · **Atualizado**: 2026-09-25  
**Status**: **F1 CML+Forti PASS · F2 CML L2 concluída no candidato · F2 Forti DEV_READY / live bloqueado externo** —
SC-CML-R **controller** `pass` · SC-FTG-R `pass`
(discovery parcial) · **SC-CML-IOSXE-R `pass`** (`b038-f1-cml-iosxe-20260922.md` · device
`iosxe-ro-lab` · HI confirmada · mgmt dedicada Day-0 · allowlist RO removida) ·
**F2 T1390 (2026-09-23):** playbooks `ssh -tt` hashes `d387e852…`/`1ee9a4bf…` · rebuild AWX ·
ida **PASS** (VLAN 3101 presente RO) · rollback AWX **FAIL** rc=2 com RO final **ABSENT** ·
**`F2_ABORTED`** · cleanup OK · residual T1391 `failed_when` · evidência
`f2-cml-iosxe-l2-vlan-t1390-20260923.md`.
**F2 T1391 (2026-09-23):** pós-condição factual no rollback · **`F2_PASS`** · evidência
`f2-cml-iosxe-l2-vlan-t1391-20260923.md`.
**F2 T1392 + release (2026-09-24):** `name`→`vlan_name` · hash ida `f5473f4b…` · AWX `sshpass`
via Dockerfile reprodutível · **`SC-CML-IOSXE-W` concluído** só em `iosxe-l2-cand-lab` ·
`iosxe-ro-lab` permanece unsupported · evidência
`f2-cml-iosxe-l2-release-20260924.md`.
**F2 Forti prep (2026-09-24):** gate proposto **`SC-FTG-W`** · FR prep
`docs/reports/2026-09-24-f2-fortigate-prep-spec.md` · evidência prep
`f2-fortigate-preparacao-20260924.md`.
**F2 Forti address_object (2026-09-24/25):** operação tipada
**`address_object`** **DEFINED/PREPARED** · `command_class=address_object` · fluxo create → RO
present → rollback delete → RO absent · **sem** attach policy/NAT/rota/intf/VDOM/user/cert ·
`lab_class=lab_fortios_address_object` · sessão `0053` + playbooks **sim** + hashes ·
`validateF2FortiosAddressParams` no pré-check · FR
`docs/reports/2026-09-24-f2-fortigate-address-object-spec.md` · WRITE metadata
`fortigate-lab-write` **PASS_METADATA_READY** (`f2-fortigate-write-credential-registration-20260925.md`) ·
veredito código/sim **`DEV_READY_PENDING_LIVE_PREREQUISITES`**
(`f2-fortigate-address-object-dev-readiness-20260925.md`) · live ainda
**`PENDING_RO_CREDENTIAL_RESEED`** + **`PENDING_SOD_EXECUTOR`** + janela (revalidar no live) · T1421 AWX rebuild
**feito** · **T1422 DONE** (`b677f24`/`ff0eee6` · HW v2 `75990095…`) · T1407 live aberto · **sem** mutação appliance ·
prep histórico `f2-fortigate-address-object-prep-20260924.md`.
· fechamento controller/Forti F1 em `docs/ops/evidence/f1-fechamento-sessoes-ro-20260921.md`
· reconciliação SDD: `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` (§7 tip `f3da8bb`)
· Agente E tip corrente: `docs/ops/evidence/campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md`
· Docs-E1b (histórico): `docs/ops/evidence/docs-e1b-sdd-matrix-20260925.md`

**Residual baixo (CML WRITE unbound):** alias cofre `cml-iosxe-lab-write` **ativa** sem
device vinculado pós-F2 CML — **RETAIN**; **não** revogar automaticamente até decisão
PM de retenção/reuso (Unknown). Não é WRITE persistente em device.

Plano guarda-chuva: `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md`.  
**Incrementos (formal 2026-09-20)**:
- `specs/0046-lab-cml-iosxe-leitura/` — controller CML + nó IOS-XE · gate **SC-CML-R** · tasks **T1300–T1329** (+ **T1309** design; **T1314** inventário dinâmico RO) · runbook `docs/runbooks/sc-cml-r-leitura.md`
- `specs/0047-lab-fortios-leitura/` — appliance `.86` · gate **SC-FTG-R** · tasks **T1330–T1359** · runbook `docs/runbooks/sc-ftg-r-leitura.md`
- Pacote comum `specs/f1-lab-readiness-common/`

**Design leitura nó IOS-XE (2026-09-21, docs-only)**:
`docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` — controller ≠ nó; RO SSH ≠ JWT;
pin SSH; discovery `show version`; inventário dinâmico RO **sem** AWX HW; reuso seguro
`iosxe.py`; **sem** connector write / playbook VLAN / F2.

**Lacuna operacional (revisão G 2026-09-21; fechada em código C2 2026-09-25)**: IOS-XE F1
passou a observar fingerprint SSH **sem autenticar** no primeiro validate (`fingerprint_ssh`
+ `host_identity_pending`). Evidência: `docs/ops/evidence/c2-semantica-comum-conectores-20260925.md`.
Pin offline / T1320 permanece válido como procedimento lab alternativo.  
**Checklist nó (Agente 5, 2026-09-21, docs-only)**:
`docs/runbooks/sc-cml-r-iosxe-node-checklist.md` — estado 2026-09-22 pós-R: alias RO OK;
SC-CML-IOSXE-R PASS; allowlist RO cleanup OK. **F2 prep (Agent A):**
`docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md` · FR
`docs/reports/2026-09-22-f2-cml-iosxe-vlan-spec.md` · faixa VLAN lab **3100–3110**
(D-CML-06 · ≠ RouterOS 3000–3010) · `lab_class=lab_cml_iosxe_vlan` · `sod_policy=strict`.

**Distinção permanente**: controller CML ≠ nó IOS-XE ≠ FortiGate appliance.  
**Paralelismo**: código CML ∥ Forti OK · **não** I/O autenticado CML+Forti na mesma sessão.  
**F2** (escrita CML/Forti): **SC-CML-IOSXE-W PASS** no candidato L2 (`iosxe-l2-cand-lab`,
2026-09-23/24) · `iosxe-ro` **unsupported** · Forti F2 = **`SC-FTG-W`** operação
**`address_object` DEFINED/DEV_READY** · live **`PENDING_RO_CREDENTIAL_RESEED` +
`PENDING_SOD_EXECUTOR`** (2026-09-25) — **sem** execução mutadora até GO.
**B-037-E3**: remoção offline WRITE RouterOS — **PENDING_OFFLINE** (2026-09-21); evidência `b037-e3-revogacao-offline-write-20260920.md` (`pass` de `93959ff` retratado).

### Pendências externas factuais — campanha SDD 2026-09-25

> Só itens com código/evidência no tip. Owner humano/infra. Sem inventar inventário.

| ID | Código factual | Evidência | Owner | Próximo passo mínimo | Critério de desbloqueio |
|----|----------------|-----------|-------|----------------------|-------------------------|
| B-038-FTG-RO | `PENDING_RO_CREDENTIAL_RESEED` · alias `fortigate-lab-ro` metadata ativa / cofre 404 | `docs/ops/evidence/f2-fortigate-sc-ftg-w-preflight-20260925.md` | Operador lab (UI/cofre `.82`) | Reseed RO pela UI até HTTP 200 na versão do alias | Validate RO `success` + HI TLS ok |
| B-038-FTG-SOD | `PENDING_SOD_EXECUTOR` · só 2 memberships lab | mesmo pré-voo | Admin plataforma | Criar 3º executor ≠ solicitante/aprovador; §6 formulário | SoD `strict` com 3 atores |
| B-038-FTG-AWX | T1421 — container AWX embute YAML address antigo | `f2-fortigate-awx-rebuild-playbooks-20260925.md` | Ops `.81` | Rebuild imagem AWX lab | **feito** 2026-09-25 · container = tip `75990095…`/`b82039c0…` |
| B-038-FTG-HASH | T1422 — republicar `content_hash` sim+HW | `f2-t1422-catalog-republish-20260925.md` · tasks 0047 | Integrator lab | **DONE** 2026-09-25 · HW v2 `75990095…` ativa · v1 `80c43bfa…` inativa · sim tip | PG = tip = CONTENT_HASHES = AWX |
| B-038-FTG-LIVE | T1407 — SC-FTG-W 3+1 | pré-voo + tasks 0047 | Operação lab pós-pré-reqs | Pré-voo PASS → só então sessão | create→RO present→rollback→absent |
| B-037-E3 | `PENDING_OFFLINE` | `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md` | Operador bancada RouterOS | Remover/desativar WRITE **no equipamento** | Prova no device (≠ só revoke cofre) |
| B-038-ADMIN-TTY | `PENDING_OPERATOR_TTY` | `docs/ops/evidence/f1-admin-password-rotation-20260921.md` | Operador (TTY) | `./db/maintenance/reset_user_password.sh` interativo | Login admin com senha nova |
| B-038-CML-WRITE | alias `cml-iosxe-lab-write` ativa sem device | `docs/ops/evidence/f2-cml-iosxe-l2-release-20260924.md` | PM | Decisão retenção/reuso (RETAIN) | Decisão PM explícita |

**Auditoria RO + planos F1/F2 (2026-09-18)**:
`docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`
(inventário autenticado **não** inventar neste backlog — pendente sessão RO).  
Forti detalhado: `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md` · runbook
`docs/runbooks/instalacao-fortigate-lab-planejamento.md`.  
CML runbook: `docs/runbooks/instalacao-cml-free-planejamento.md`.  
Preflight único: `docs/runbooks/f1-readiness-checklist-cml-forti.md`.  
Topologia: `docs/runbooks/topologia-vms-netops.md`.

**Modelo**: `.86` = **FortiGate-VM (appliance FortiOS)** — não host Linux; sem SSH Ubuntu; sem
Compose/Git/OpenBao na appliance. NetOps validate via `.82`/`.81` (D-F-04).

**Decisões**: D-CML-01 / D-F-01 **elevados** pela formalização de spec (2026-09-20).  
D-CML-02 / D-F-02 + **alias RO** bloqueiam sessão lab. Autonomia de Laboratório cobre guardas
técnicos quando alvo declarado. **D-F-07** IDs definidos no pacote comum (ratificação no
formulário se exigida). D-F-12: auditoria humana console/GUI Forti **RO** permanece válida.

**Artefatos F1:**
- Formulário abertura: `docs/runbooks/f1-formulario-abertura-cml-forti.md`
- Auditoria humana GUI: `docs/runbooks/f1-auditoria-humana-cml-forti.md`
- Checklist nó IOS-XE (prep): `docs/runbooks/sc-cml-r-iosxe-node-checklist.md`
- Checklist F2 VLAN IOS-XE (prep): `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md`
- Evidência F2 CML (template): `docs/ops/evidence/f2-cml-iosxe-vlan-TEMPLATE.md`
- Checklist F2 Forti (prep): `docs/runbooks/sc-ftg-w-f2-prep-checklist.md`
- Evidência F2 Forti (template): `docs/ops/evidence/f2-fortigate-TEMPLATE.md`
- FR F2 Forti prep: `docs/reports/2026-09-24-f2-fortigate-prep-spec.md`
- FR F2 Forti address_object: `docs/reports/2026-09-24-f2-fortigate-address-object-spec.md`
- Evidência F2 Forti address_object (stub): `docs/ops/evidence/f2-fortigate-address-object-prep-20260924.md`
- Gates ≠ SC-134/SC-119: `specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`
- Estados F1: `specs/f1-lab-readiness-common/operational-states.md`
- Evidência: template `b038-f1-leitura-lab-TEMPLATE.md` · B038 datados `b038-f1-cml-20260921.md` /
  `b038-f1-forti-20260921.md` · stubs PENDING superseded · fechamento
  `f1-fechamento-sessoes-ro-20260921.md` · cleanup `f1-cleanup-pos-sessoes-20260921.md`
- RBAC/contratos: `docs/reports/2026-09-18-prep-rbac-contratos-f1-cml-forti.md` + deltas em `specs/0046…/contracts` e `specs/0047…/contracts`

### B-043 · Copy SC-134 vs SC-134-R + `sod_policy` (proposta → backlog se PM aprovar)

**Origem**: `docs/reports/2026-09-18-ux-backlog-galeria-vs-atual.md` · **Aberto em**: 2026-09-18  
**Status**: **copy concluída em 2026-10-14**, desacoplada do piloto WRITE. Banner, checklist e mensagem de sessão não autorizada dizem que SC-134-R é leitura e que SC-134 exige sessão de escrita própria e autorizada. A leitura não libera WRITE, firewall nem outras operações. Esta copy não valida piloto WRITE e não libera I/O. **B-043b** concluído em 2026-10-15: o plano mostra o `sod_policy` recebido, sem seletor e sem inferir fabricante.

| Subitem | Prioridade | Escopo |
|---------|------------|--------|
| **B-043** | P0 | Banner/checklist do plano: SC-134-R = leitura; SC-134 = escrita só com auth de sessão distinta (≠ SC-134-R); sem sugerir firewall/WRITE pela UI |
| **B-043b** | P1 | **feito** — texto somente leitura: `lab_rbac` = autorização por papéis; `strict` = segregação estrita; ausente ou não reconhecido = “Política não informada”; sem input/select |

**Aceite**: strings claras; zero mudança de RBAC/contratos/gates; zero liberação de I/O.  
**Não confundir com**: **B-039** (OrgNav), **B-040** (painel), **B-041** (tokens) —
entregues na trilha `feature/napalm-get-facts` (2026-11-29). Na mesma trilha:
UX-R1…R7 (B-049), KPI alertas no painel (B-053 parcial), diff Oxidized em card
(B-052 UI), densidade credenciais/destinos (B-054). Galeria ainda pode receber
polish residual fino; PNG `/destinos` (B-051) permanece gap de apresentação.  
**B-042**: **não** criar — ver **B-028** / T948.

### B-030 · Launch AWX fora da transação — **escopo transacional concluído** (validação local)

**Origem**: Incremento 6 / 0044 · T1083 / SC-119 · **Aberto em**: 2026-09-14 · **Decisão**:
opção A autorizada em 2026-10-14. Escopo entregue em `b05151a` (executar), `2131c8b`
(rollback) e `8148afd` (callback).

`POST …/executar`, `POST …/rollback` e o rollback automático do callback usam
transações curtas. O HTTP de launch corre fora delas. O callback confirma
`pos_checagem_falhou` antes de chamar o rollback. No executar, `awx_job_id` e
`automation.execution.started` fecham juntos; no rollback, `awx_job_id` e
`automation.rollback.started`. Timeout ou resposta inconclusiva grava
`launch_incerto`, mantém a linha em aberto e não relança. Não há fila geral, outbox
nem reconciliador AWX. A intenção de rollback automático que sobrevive à
interrupção está em **B-048**: só `pendente` é retomada. O job de 30 minutos não
encerra `launch_incerto` (`timeout_at` infinito).

Validação local nos três commits: testes direcionados, typecheck, lint dos
arquivos alterados e `gitleaks` no stage. Não houve launch AWX live nem
certificação de recuperação.

**Proposta original:** `docs/reports/2026-09-14-b030-proposta.md`.

---

## Itens abertos pós-revisão Corte A (2026-09-11) — atualizado

### B-025 · Paridade `rejectPlan` × `plano_expirado` — **versionado em `bdd5fb87`**

`rejectPlan` recusa plano vencido com 409 `plano_expirado`, alinhado a `approvePlan`. Um teste unitário cobre a reprovação. Commit `bdd5fb87` (2026-09-11), ancestral de `627dbc0`.

### B-026 · Códigos DomainError vs enum OpenAPI — **atendido** (contrato vigente)

Confirmado pelo PM (2026-09-11). Conferido em 2026-10-14, sem nova versão de
contrato e sem publicação de release.

Os 95 códigos de `CODIGOS_HTTP_AUTOMACAO` em
`apps/web/tests/contract/automacao-awx-real-contract.spec.ts` estão no enum
`ErrorCode` de `api-automacao-governada-v3.yaml` (108 membros; nenhum código
anterior foi removido). O cliente lê `{ error, code }` em `codigoErroApi` e
usa o código de domínio quando `code` é o alias `not_found`. Rotas, status
HTTP e payload não foram alterados. O teste de contrato não foi reexecutado
nesta conferência.

### B-027 · Ocultar `intent_text` para `leitor` — **aprovado · implementar em W7-CorteB / T947**

Campo permanece no banco; respostas GET para papel `leitor` omitem o texto.

### B-028 · Reprovar, cancelar e conflito na tela — **encerrado na jornada de browser**

Autorizado em 2026-10-15, sem campanha E2E. O banner de conflito diz que a
submissão está bloqueada. Recusa de `plano_expirado`, `auto_aprovacao_negada`
e `conflito_imperativo_pendente` usa o mapa existente e não aparece como
sucesso. Enquanto a requisição corre, um segundo envio da mesma ação é
ignorado. Justificativa e plano permanecem na tela se a resposta falha.
Endpoints, permissões e máquina de estados não mudaram.

Validação desta fatia: testes unitários do mapa e da fonte da tela, typecheck
e lint. Em 2026-10-15, num clone isolado na `.81` fixado em `bdf4473` (o
checkout antigo `feature/routeros-vlan-lab` não foi alterado), o Playwright
executou os três cenários de `automacao.spec.ts`: reprovar, cancelar rascunho
e banner de conflito. Resultado: 3/3 em 20,6 s, no loopback `:3100`, com
Postgres e OpenBao efêmeros do harness oficial. O status ficou Reprovado,
Cancelado e Requer revisão, com o banner visível e sem painel de execução no
conflito. Essa mesma execução é o smoke de browser. Não é prontidão de
produção. Repetir, a partir de `apps/web` e com o build já feito:
`sh tests/e2e/run-t948.sh`.

---

## Classificação e roadmap — 2026-09-11 (atualização pós D-5-B)

### Bloqueadores de produção

| Item | Motivo |
|------|--------|
| **B-013** | `audit_log` org sem env (classificação; corpo indica RESOLVIDO em 0016 — reconciliar) |

> T639 / T781 / B-017 — **retirados** como bloqueador humano (2026-11-29, dono).

### MVP

B-003, B-006, 0041 T783–785, **B-028**, commit autorizado Corte A + B-025.

### Próximo release

**W1-AwxReal / W2-AwxReal** (implementação 0044 — D-6 e T1018 aprovados/autorizados em
2026-09-13). **B-026** foi conferido no contrato vigente em 2026-10-14, sem versão nova.

### Pós-MVP

B-001, **W6-Inc41** (≠ dia de W5-Inc41), B-020–022, T634–636, LLM real, tickets,
vendors além do piloto; hardware **produção** (além do lab B-029).

### Lab RouterOS / Fase B — atualizado 2026-09-18

| Classe | Itens |
|--------|-------|
| Leitura (SC-134-R) | ✅ evidência 2026-09-18; RO retida (**D-B-09**); **B-032**/**B-034** fechados na trilha READ |
| W4-C prep | ✅ commitada — `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`; **sem** I/O WRITE |
| Próximo marco WRITE | Autonomia de Laboratório; **T1265 feito**; T1271/T1258/dual-apply/sessão API → T1261 |
| Pós-piloto | **B-037** encerramento · **B-038** CML/Forti · roadmap `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md` |
| UX destinos | **B-036 RESOLVIDO** (UI+unit+E2E/axe `.82` 2026-09-18) |
| Hardening lab `.82` | **B-033** |
| Bloqueador produção | B-013 (T639/T781/B-017 retirados 2026-11-29) |

### Decisões PM

| ID | Estado |
|----|--------|
| D-5-B-01…10 | **Feitas** |
| ADRs 0029–0032 | **Aprovados** |
| T918 (código Corte B) | **Feita** (W5–W8 entregues; mock) |
| D-6-01…12 | **Aprovadas** (todas A, PM Ricardo, 2026-09-13) |
| ADRs 0033–0036 | **✅ Aprovadas** (PM Ricardo, 2026-09-13) |
| T1018 (código AWX Real) | **Autorizado** (PM Ricardo, 2026-09-13) |
| T781 + W5-Inc41 | **Encerrado** (interno Renove, 2026-11-29) |
| W6-Inc41 | Fora desta sprint |
| D-C-01 / D-C-02 / D-C-03 / D-C-04 / D-C-06 / D-C-07 | **Autorizado (lab)** — Política de Autonomia de Laboratório |
| Gate server-side HW (T1265) | **código feito**; sessão API na execução lab |
| T1271 playbook HW | YAML + hashes versionados; homologar catálogo na sessão |

---

## Classificação e roadmap — 2026-09-18 (pós prep W4-C)

> Revisão após **Autonomia de Laboratório** (2026-09-18). Guardas técnicos permanecem.
> **SC-134 lab executável** com dual-allowlist, WRITE, playbook HW, sessão T1265, 3+1, evidência,
> cleanup. Esta entrada de política **não** substitui a evidência de I/O.

### bloqueador de produção

| Item | Motivo (resumo) |
|------|-----------------|
| **B-013** | Classificação mantida no roadmap; corpo do item indica RESOLVIDO (0016) — reconciliar na promoção |

> B-017 / T781 / T639 — **não bloqueiam** promoção interna (2026-11-29).

### pré-requisito SC-134 (guardas lab)

| Item | Nota |
|------|------|
| **D-C-01** | Autorizado (lab) — sessão server-side |
| **D-C-02** | Autorizado (lab) — dual `/32:443` + callback + trap |
| **D-C-03** | Autorizado (lab) — `.82` worker RO; `.81` AWX writer |
| **D-C-04** | Autorizado (lab) — WRITE ≠ RO; origem `.81` |
| **D-C-06** | Autorizado (lab) — T1271 YAML+hash; homologar catálogo |
| **D-C-07** | Autorizado (lab) — janela/backup/operador na evidência |

| **B-031** (trilha WRITE) | Prep W4-C ✅; SC-134 lab sob Autonomia |
| **T1257** | `livePrecheck` no execute (partial; default OFF) |
| **T1258** | Alias WRITE — origem RouterOS só `.81` |
| **T1260** | Parser discovery serial/uptime (AC-B03 parcial) |
| **T1261** | Sessão 3+1 — executável com guardas verdes |
| **T1262** | Códigos UI vs OpenAPI v3 |
| **T1265** | Gate 409 HW — **código feito** |
| **T1271** | Playbook HW HTTPS — **YAML/hashes no git** |
| **T1272** | Dual-allowlist: scripts + apply temporário na sessão |

### próximo release

| Item | Nota |
|------|------|
| **B-030** | Escopo transacional concluído e validado localmente (`b05151a`, `2131c8b`, `8148afd`); sem certificação live |
| **B-048** | Intenção persistida; sem retry. GET só com `awx_job_id` gravado e `execution_id` da compensação; sem id, sem resolução automática |
| **0044** W1–W2-AwxReal | AWX lab real (simuladores); T1018 autorizado |
| **B-026** | Enum `ErrorCode` vigente já cobre os códigos HTTP citados; sem release nova |
| **B-028** | Encerrado: T948 3/3 e smoke na `.81`, commit `bdf4473`; repetir com `sh tests/e2e/run-t948.sh` |
| **B-025** | Commit Corte A quando autorizado |
| **B-003**, **B-006**, **0041 T783–T785** | Convergência MVP / compliance |

### pós-MVP

| Item | Nota |
|------|------|
| **B-037** | Encerramento piloto 0045 — plano doc-only; **NÃO EXECUTAR** agora |
| **B-038** | Pilotos CML (`.85`) / FortiGate-VM (`.86`) — labs sob Autonomia de Laboratório; prioridade B-037 recomendada |
| **B-043** / **B-043b** | Copy SC-134 concluída; `sod_policy` só como texto do valor recebido |
| **B-039–B-041** | OrgNav / painel / tokens galeria — **entregues** na trilha `feature/napalm-get-facts` (2026-11-29) |
| **B-029** | Hardware produção além do lab 0045 |
| **B-001**, **B-019** / W6-Inc41, **B-020–B-022** | Admin, firewall host INPUT data bridge, Copiloto pós-piloto |

### Lab RouterOS — snapshot 2026-09-18

| Classe | Itens |
|--------|-------|
| Leitura | SC-134-R ✅ (`docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md`); RO retida **D-B-09** |
| W4-C prep | ✅ — sem I/O WRITE |
| WRITE | **Autorizado (lab)** — Autonomia de Laboratório + guardas; I/O na sessão T1261 |
| Phase 6 aberto | T1257, T1258, T1260, T1261, T1262; **T1265/T1271/T1272** docs/código prontos |
| Encerramento / futuro | **B-037**, **B-038** |
| Copy UX | **B-043** / **B-043b** feitos; UI galeria **B-039–B-041** entregues (nav/painel/tokens) |

---

## Classificação e roadmap — 2026-09-18 (prep operacional SC-134 + F1)

> Revisão documental (sem I/O HW, sem commit automático).  
> Formulários: `sc134-formulario-autorizacao-operacional.md` · `f1-formulario-abertura-cml-forti.md`.  
> Relatório: `docs/reports/2026-09-18-prep-operacional-sc134-f1-consolidado.md`.

### Prontidão

| Trilha | Estado |
|--------|--------|
| SC-134 escrita | **Autorizado (lab)** — Autonomia de Laboratório; guardas + T1261 |
| F1 CML/Forti | **Spec formal W0** (0046/0047); código ∥ OK; I/O autenticado serializado; RO até alias; F2 fora; design nó IOS-XE `2026-09-21-design-leitura-iosxe-cml-f1.md` |
| B-037-E3 | **PENDING_OFFLINE** (2026-09-21); stub `b037-e3-revogacao-offline-write-20260920.md` — `pass` indevido retratado |
| Gates leves `.82` | typecheck · lint · unit · contract · trace · gitleaks (prep) |

---

## Pendências externas — campanha 2026-09-25

> Só itens que **não** são código implementável sem humano/cofre/infra/equipamento.  
> Tip de referência: `1184a6c`. Checklist local: `docs/reports/2026-09-25-release-readiness-local.md`.  
> Stub campanha: `docs/ops/evidence/campanha-desenvolvimento-final-20260925.md`.

| Código / item | Fato (evidência) | Owner | Próximo passo mínimo | Critério objetivo de desbloqueio |
|---------------|------------------|-------|----------------------|----------------------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | `fortigate-lab-ro` metadata ativa; valor operacional cofre **404** (`f2-fortigate-sc-ftg-w-preflight-20260925.md`) | Operador lab / UI OpenBao | Reseed RO pela UI (sem chat/Git/`kv get` no agente) | Cofre HTTP **200** na versão do alias + pré-voo SC-FTG-W sem este código |
| `PENDING_SOD_EXECUTOR` | Só 2 usuários no membership; §6 formulário sem executor distinto (`f2-fortigate-sc-ftg-w-preflight-20260925.md`) | Admin lab / PM | Criar 3º usuário executor ≠ solicitante/aprovador e preencher §6 | Membership com 3º ator + formulário §6 preenchido + pré-voo sem este código |
| Janela live SC-FTG-W | Janela formulário futura / requer revalidação humana no pré-voo (`DEV_READY` + pré-voo) | Solicitante / aprovador | Confirmar ou reaprovar janela UTC no formulário | Pré-voo sem `PENDING_WINDOW_REAPPROVAL` e dentro da janela aberta |
| Republicar `content_hash` Forti address (T1422) | **DONE** 2026-09-25 · PG HW v2 `75990095…` · evidência `f2-t1422-catalog-republish-20260925.md` | — | — | Hash disco = container = catálogo = `CONTENT_HASHES.md` |
| **B-037-E3** | Remoção/desativação conta WRITE no **equipamento** não provada (`PENDING_OFFLINE`) | Operador bancada | Winbox/CLI local — remover WRITE lab; **não** via NetOps/AWX; RO intacta | Stub E3 com prova factual no box → `PASS` (sem inferir de revoke PG/cofre) |
| `F2_UNSUPPORTED_ON_IOL` (`iosxe-ro`) | IOL-XE sem feature set VLAN L2; F2 VLAN **não** alvo | Produto / lab CML | Homologar nó L2 distinto (já: `iosxe-l2-cand-lab`) — **não** forçar F2 no IOL | Tag `cml_iosxe_vlan_l2_capable` só após prova RO; IOL permanece unsupported |
| F2 CML além de `iosxe-l2-cand-lab` | F2 VLAN L2 **fechada só** nesse candidato (`f2-cml-iosxe-l2-release-20260924.md`) | Produto | Novo candidato L2 + RO capable + checklist F2 — ciclo novo | Evidência F2_PASS no **novo** device nomeado; `iosxe-ro` intocado |

**Não listar como dívida de código:** bloqueios live Forti acima · E3 offline · unsupported IOL.  
**Não** declarar desbloqueio sem evidência sanitizada datada.

### B-045 · Semântica comum residual pós-C2 (Junos + WRITE)

**Origem**: Fase C campanha / Subagente C2 · **Aberto em**: 2026-09-25 · **Decisão**: adiar
(refactor C2 cobriu CML/IOS-XE/Forti/RouterOS validate RO; não amplia produto WRITE)

| Subitem | Estado | Nota |
|---------|--------|------|
| **B-045a** Junos anti-TOFU | DONE | `gate_ssh_sem_pin` + observe FP SSH sem autenticar (paridade IOS-XE/C2); 2026-09-25 |
| **B-045b** Dataclass `Resultado*` | DEFERRED_ROI | Cinco `Resultado*` + `RespostaValidacao` idênticos; contrato já na orquestração — EXTRACT sem ganho fail-closed; 2026-09-25 |
| **B-045c** Sessão/rollback/cleanup WRITE | EXTRACT_MINIMAL | Snapshot cleanup + shape sessão + tags cross-vendor; CRUD/bind/AWX = DEFERRED_SCOPE; 2026-09-25 |

Evidência C2: `docs/ops/evidence/c2-semantica-comum-conectores-20260925.md`.  
Evidência B-045b: `docs/ops/evidence/b045b-resultado-dataclass-20260925.md` (veredito **DEFERRED_ROI**).  
Evidência B-045c: `docs/ops/evidence/b045c-write-cleanup-20260925.md` (veredito **EXTRACT_MINIMAL**; residual DEFERRED_SCOPE).

### B-046 · Paridade de ownership e VLAN ambígua nos playbooks homologados

**Origem**: campanha pós-0056, varredura de simuladores, 2026-09-28 · **Decisão**: adiar a edição do YAML

Os classificadores da plataforma já recusam prefixo de `netops-f2:` e stdout de VLAN que mistura a frase de ausência com a tabela ainda presente. Os playbooks em `deploy/compose/awx-lab/playbooks/` continuam com `regex_replace` que remove `.` e com `in` por substring (`lab_fortios_address_object*.yml`, `rollback_fortios_address_object_hw.yml`, `rollback_cml_iosxe_vlan.yml`).

Não foram alterados nesta campanha: `content_hash` está pinado no pré-voo, nos testes e em `CONTENT_HASHES.md`, e a republicação do catálogo é ato de `admin_plataforma` (D-6-07). O script `hash_playbooks.sh` não reescreve o manifesto.

Quando for retomado, a entrega precisa incluir, juntas: YAML com a mesma fronteira de token da plataforma, hashes novos, pré-voo e testes que citam o hash, e homologação do catálogo no laboratório — sem I/O de escrita em equipamento.

### B-047 · Rollback de policy Forti trata ausência como concluído

**Origem**: campanha pós-0056, varredura de simuladores, 2026-09-28 · **Decisão**: adiar a edição do YAML

`rollback_fortios_fw_policy.yml` aceita HTTP 404 no PUT e no GET. O assert que exige `status == disable` só corre quando o GET é 200, então policy ausente termina com rc 0. O simulador responde 404 para policy inexistente. O controlador de lab mapeia rc 0 com `rollback: true` para `rollback_concluido`, e o callback audita sucesso.

O YAML não foi alterado: o hash está pinado e a republicação é ato de `admin_plataforma`. A correção, quando retomada, precisa falhar o assert também no 404, atualizar o hash e homologar o catálogo juntas.

### B-048 · Recuperação durável do rollback automático — **implementado** (validação local)

**Origem**: fechamento do B-030 · **Aberto em**: 2026-10-14 · **Decisão**: autorizada
em 2026-10-14, só a intenção de compensação. Sem fila geral, outbox ou reconciliador AWX.

A transação do callback grava `pos_checagem_falhou` e uma linha em
`automation_rollback_intent` (`pendente`, chave única na execução de ida). O HTTP
corre depois, em transações curtas. O ciclo do agendador retoma só `pendente`.
`tentativa_iniciada` e `resultado_incerto` não voltam a `pendente` e não repetem
o launch. Um callback posterior da compensação pode marcar `launch_confirmado`
sem reabrir execução terminal. Principal e os guards de `dispararRollback` são
relidos no disparo; a isenção de janela do automático (D-5-B-03) permanece.

Não é entrega exatamente uma vez. A consulta ao AWX é só `GET /api/v2/jobs/{id}/`
quando a compensação única já tem `awx_job_id` gravado no mesmo par da intenção
e da execução de origem. A associação exige que o job devolva
`extra_vars.execution_id` igual ao id dessa compensação. Sem esse vínculo, ou
sem `awx_job_id`, não há resolução automática: coincidência do número não
confirma, e o diagnóstico da incerteza permanece. 404, ambiguidade ou
indisponibilidade mantêm o estado. Job associado não significa rollback
concluído. A leitura da execução e a tela mostram o estado; a lista traz a
contagem sem desfecho, sem retry. Validação local direcionada. Smoke de
browser não executado: a interface local não estava acessível. Sem
certificação live.

### B-049 · Flake ocasional em `mtls-negative` (curl exit 35) no CI paralelo

**Origem**: CI PR #1 tip `932aad1`, 2026-11-29 ·
**Estado**: **mitigado** — `mtls-negative.spec.ts` faz um único retry quando curl sai 35
(transporte SSL transitório); não mascara recusa de política mTLS. Serializar o spec
em relação a outros jobs no mesmo listener permanece opcional se o flake voltar.
