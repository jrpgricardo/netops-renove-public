# Implementation Plan: Endurecimento e Fronteira de Execução (1A.2)

**Branch**: `001a2-endurecimento-fronteira` | **Date**: 2026-08-27 | **Spec**: [spec.md](./spec.md)

**Pré-requisito cumprido**: o 1A.1 convergiu em 2026-08-27 — 71 tarefas, nove gates verdes,
`/speckit-converge` sem achados remanescentes. A spec deste incremento declarava bloqueio até essa
convergência; ele está levantado.

## Summary

O 1A.1 entregou controles **corretos**. Este incremento os torna **resilientes** e abre a fronteira de
execução que o produto vai precisar.

A garantia de falha fechada do 1A.1 (FR-047) vale por construção — registro e operação na mesma
transação. Ela não cobre dois casos, e são eles que justificam este incremento:

1. **Eventos que nascem fora do processo da aplicação.** Quando o worker existir, suas recusas
   acontecem antes de qualquer transação da aplicação. Precisam de caminho próprio, com escopo
   derivado da identidade verificada e nunca do que o remetente alega.
2. **Incapacidade de persistir que não se manifesta como erro de transação.** Disco cheio, permissão
   revogada e réplica somente-leitura respondem a uma conexão e falham na escrita. O 1A.1 já sonda a
   capacidade de gravar (T064); falta o alerta, a meta e o runbook que tornam a sondagem acionável.

A instalação passa de **três serviços para quatro**: aplicação, banco, cofre e **worker**. Com o quarto
vem a primeira fronteira entre processos do produto — e com ela, PKI interna, identidade de serviço e
um segundo runtime.

Quatro decisões do responsável pelo produto, tomadas em 2026-08-27, sustentam este plano e estão
detalhadas em [research.md](./research.md):

- **Worker em Python isolado**, em contêiner próprio, como base para Nornir/NAPALM e integrações
  futuras. Fronteira com contratos versionados, mTLS, identidade de serviço e mínimo privilégio.
- **Alertas por painel e webhook HTTPS** configurável por organização e ambiente, com entrega
  auditável, backoff, timeout, estado de entrega e payload sanitizado. Integrações diretas com ITSM,
  Slack, Teams, e-mail, WhatsApp e Telegram ficam **fora** deste incremento.
- **Janela operacional 8x5** — segunda a sexta, 08:00–18:00, no fuso configurado do cliente, excluindo
  janelas de manutenção aprovadas. A meta de 99,9% da trilha é calculada só nessa janela, com modelo
  que permite evoluir para 24x7 sem reescrever a medição.
- **B-002 entra neste incremento**: consolidar `switchScope` na rota de troca de escopo, ou removê-lo,
  com teste correspondente.

## Technical Context

**Language/Version**: TypeScript 5.x sobre Node.js 22 LTS (aplicação) **e Python 3.12** (worker) — o
segundo runtime entra aqui, pela primeira vez no produto.

**Primary Dependencies**: da aplicação, o que o 1A.1 já usa (Next.js 15, Zod, Drizzle, Argon2,
OpenBao). Do worker: FastAPI para a fronteira HTTP, `hvac` ou cliente equivalente do OpenBao para
verificação de política sem leitura de valor, e uma biblioteca de fila local durável para a retenção de
eventos de FR-021. **Nornir e NAPALM não entram neste incremento** — o worker nasce como fronteira
autenticada e preflight; a execução contra equipamento é do Incremento 2. A escolha de Python é o que
os torna possíveis depois sem reescrita.

**Storage**: PostgreSQL 16 e OpenBao, ambos já do 1A.1. Acrescenta-se:
- `retention_policy` ganha sobrescrita **por tipo de dado** (FR-017), com a regra de prevalecer o prazo
  mais longo;
- estado de entrega de webhook, com tentativas e desfecho (decisão B);
- **fila local durável no worker**, fora do PostgreSQL — o worker **não acessa o banco diretamente**
  (FR-019), então a retenção de eventos não pode morar lá. Limite de 10.000 eventos ou 100 MB, com
  falha fechada ao atingir (ADR-0010);
- `audit_log` ganha `event_id` único e nulo-permitido, com índice parcial (ADR-0013);
- `organization` ganha `timezone` obrigatório em IANA, padrão `America/Sao_Paulo` (ADR-0012).

**Testing**: Vitest e Playwright na aplicação, `pytest` no worker, Testcontainers para PostgreSQL,
OpenBao e o próprio worker. Três classes de teste novas, que o 1A.1 não tinha como exercitar:
- **TLS negativo**: sem certificado, de outra autoridade, expirado e revogado — cada um com desfecho
  próprio (FR-034, SC-007);
- **falha fechada estendida**: derrubar a trilha e confirmar recusa de operação crítica que **não**
  compartilha transação com ela (FR-021, SR-006);
- **reenvio sem duplicar**: o worker retém enquanto a ingestão está fora e reenvia sem duplicata
  quando volta (FR-021).

**Target Platform**: Linux em contêineres, instalado no ambiente do cliente via Docker Compose, sem
exigência de acesso à internet em tempo de execução. O webhook de alerta é a **primeira saída de rede
iniciada pela plataforma** — e é por isso que ele exige allowlist por organização e ambiente.

**Project Type**: aplicação web, banco, cofre e worker — quatro serviços, **dois runtimes**.

**Performance Goals**: p95 da API interna ≤ 500 ms **excluindo dependência indisponível** (FR-038,
SC-008). A exclusão importa: medir o tempo de uma chamada que espera um cofre fora do ar mede a
indisponibilidade, não a API. Disponibilidade do plano de controle 99% e da trilha 99,9%, ambas na
janela 8x5 acordada.

**Piso de cobertura** (Constitution v1.1.0): **mantido em 70% global**, com **90% nos módulos de risco
crítico**, que passam a incluir os novos: `apps/web/lib/{scope,rbac,audit,vault,identity,retention,alerting}`,
`apps/web/lib/db/client.ts` e `apps/worker/{identity,ingest}`.

**Quando cada piso entra em vigor**: os do 1A.1, os do worker, `lib/db/client.ts` e `lib/identity`
(T120) já estão ativos. Os
de `lib/retention` e `lib/alerting` entram **junto dos módulos**, na US3 (T108 e T178, movidas do Setup
e do Polish em 2026-08-28). Limiar apontando para diretório inexistente ou é ignorado em silêncio — e
então não é piso — ou deixa o CI vermelho por semanas, o que ensina a ignorar o CI. Nenhum módulo de
fachada é criado para satisfazer configuração. O piso não baixa por haver um runtime novo — um worker mal
coberto é justamente onde a fronteira falharia sem ninguém ver.

**Constraints**: tudo do 1A.1 continua valendo. Acrescentam-se:
- o worker **não acessa o banco**, em nenhuma hipótese (FR-019) — inclusive `service_identity`, que é
  consultada pela **aplicação** (ADR-0010);
- o worker valida **apenas a cadeia mTLS** e a **claim interna assinada** que a aplicação emite; ele
  **nunca** aceita `org_id` ou permissão vindos soltos no corpo da requisição;
- o preflight verifica **existência e política**, e **não lê valor** — SR-008 do 1A.1 continua íntegro. Desde
  a revisão de 2026-08-27 quem o executa é a **aplicação**, com o cliente de cofre sem leitura do 1A.1;
  o worker não participa dele (ADR-0010);
- o worker **não alcança o cofre nem o banco pela rede**, e não recebe token, URL nem variável de
  ambiente de nenhum dos dois. Sua saída na rede interna alcança **apenas a aplicação em `web:3443`**,
  por mTLS. **A segmentação do Compose sozinha não entrega isso**: ela separa o DNS e a rota por IP
  permanece — medido em 2026-08-27. A garantia vem da **política de firewall do host** (nftables ou
  iptables), que nega egress para PostgreSQL e OpenBao **inclusive por IP**, casa pela identidade de
  rede Docker e sobrevive a recriações (ADR-0010, T187–T189);
- **Docker Desktop e OrbStack não são homologados** para essa garantia: falharam no teste por IP e
  servem apenas a desenvolvimento. O ambiente homologado do MVP é **Linux com nftables**;
- a política de isolamento é **ancorada na chain `DOCKER-USER`**, consultada antes das chains de
  encaminhamento do Docker, e **não** numa chain própria de mesma prioridade — que teria ordem de
  avaliação indefinida. Cada regra é identificável por comentário, a aplicação é idempotente e a
  limpeza remove **apenas** o que este projeto criou (ADR-0010);
- o host homologado carrega **`br_netfilter`** com `net.bridge.bridge-nf-call-iptables=1`, de forma
  persistente: sem ele o tráfego **dentro** da bridge não atravessa o netfilter, e o worker alcança
  qualquer porta do `web` — a promessa de "apenas `web:3443`" seria falsa. O efeito vale para **todas**
  as bridges do host, e está declarado no ADR-0010;
- **o ambiente de validação faz parte da garantia**: a política precisa ser exercitada num host Linux
  dedicado, com roteiro reprodutível e limpeza garantida mesmo em falha (T191–T193). Uma garantia que
  nunca roda onde vale é uma afirmação, e T188 não é aceita fora desse ambiente;
- a PKI é gerada **antes** do `docker compose up`, e os certificados são montados em **somente
  leitura** na aplicação e no worker — nenhum contêiner emite a própria identidade;
- o escopo de evento ingerido vem da **verificação**, nunca da alegação (FR-020, SR-005);
- **não existe interruptor para desligar a falha fechada** — o runbook diz isso explicitamente;
- **NTP sincronizado é pré-requisito de instalação**: com mTLS, deriva de relógio vira falha de
  certificado, e a causa fica escondida atrás do sintoma errado (ADR-0012).

**Scale/Scope**: mesma escala do 1A.1 — até 10 organizações, 2 a 4 ambientes cada. 14 requisitos
funcionais, 3 de segurança e 5 critérios de sucesso, mais o item B-002 vindo do backlog.

## Constitution Check

Avaliação contra a Constitution **v1.1.0**.

| # | Princípio | Como o desenho atende | Gate |
|---|---|---|---|
| I | Segurança por Padrão | SR-008 do 1A.1 permanece: o preflight verifica **política e existência**, nunca lê valor, e isso é comprovável na trilha do próprio cofre. Payload de webhook é sanitizado pela mesma lista de permissão da trilha. Certificados de serviço não são versionados. | PASS |
| II | Segregação Multitenant | Escopo de evento ingerido vem da identidade verificada (FR-020). Divergência entre alegado e verificado vai para escopo de sistema **com a divergência anotada** — nunca para o escopo alegado. Webhook é configurado por par organização+ambiente, e um alerta de um tenant não alcança o endpoint de outro. | PASS |
| III | LGPD, Mínimo Privilégio e Auditoria Imutável | A ingestão é somente-adição, como a trilha. Retenção por tipo **nunca encurta** o prazo aplicável (FR-017) — retenção não pode virar meio de contornar imutabilidade (SR-009). Expurgo registrado na trilha. | PASS |
| IV | Integrações Multivendor Desacopladas | A fronteira aplicação↔worker tem contrato versionado (`probe-v2` 2.0.0, `audit-ingest-v1` 1.2.0; `probe-v1` fica como legado depreciado, preservado inalterado — a quebra ganhou versão nova em vez de ser dissolvida na anterior), e as rotas de produto que o incremento acrescenta são publicadas em `product-api-v1-1a2.yaml` **com a célula correspondente em `rbac-matrix-1a2.md`** — rota sem célula é rota morta. O worker nasce atrás desse contrato, o que é o que permite Nornir/NAPALM entrarem depois sem tocar na aplicação. | PASS |
| V | Operação Crítica com Humano no Circuito | O preflight **não abre conexão com equipamento** e não executa nada. Nenhuma operação deste incremento alcança dispositivo de rede. | PASS |
| VI | Observabilidade como Requisito de Produto | É o incremento que fecha o princípio: métricas com limiares por ambiente (FR-038), saúde de cofre, worker, banco e trilha como superfície de produto (FR-039), alerta na primeira ocorrência com runbook (FR-043). | PASS |
| VII | Interface Operacional NOC/SRE | O painel de saúde do 1A.1 ganha worker e trilha, com estado, momento da verificação e rótulo textual. O alerta aparece no painel antes de sair por webhook — o operador não depende de canal externo para saber. | PASS |
| — | Qualidade, Testes e Compatibilidade | Piso mantido e estendido ao worker. Contratos versionados desde o início. Três classes de teste negativo que o 1A.1 não podia ter. | PASS |
| — | Decisões Arquiteturais | Três ADRs novos: worker Python, alertas com webhook, janela de disponibilidade. Detalhados abaixo. | PASS |

**Nota sobre o Princípio I e o webhook**: o webhook é a primeira saída de rede iniciada pela
plataforma, e isso merece ser dito em voz alta. Ele carrega **metadado de alerta**, nunca conteúdo de
auditoria nem valor de segredo, e passa pela mesma redação por lista de permissão que a trilha usa. O
destino é configurado por organização e ambiente, e um payload que não caiba na lista não é enviado —
falha fechada, como o resto.

## ADRs deste incremento

Quatro, todos escritos e aceitos em 2026-08-27, antes de qualquer tarefa:

| ADR | Assunto | O que fixa |
|---|---|---|
| [**ADR-0010**](../../docs/adr/0010-worker-python-isolado.md) | Worker Python isolado como segundo runtime | Ciclo de vida, escalabilidade (um por instalação, sem fechar a porta a vários), isolamento sem acesso ao banco, e o limite da fila local: 10.000 eventos ou 100 MB, falha fechada ao atingir, alerta aos 80%. |
| [**ADR-0011**](../../docs/adr/0011-alertas-painel-e-webhook.md) | Alertas por painel e webhook HTTPS | Allowlist de destino da instalação, política de tentativa (5 tentativas, backoff exponencial, timeout de 5 s), o que é sanitizado, isolamento entre tenants, e por que ITSM/Slack/Teams ficam fora. |
| [**ADR-0012**](../../docs/adr/0012-janela-operacional-e-disponibilidade.md) | Janela 8x5, relógio e sondagem | O que conta como indisponibilidade, exclusão de manutenção declarada antes, `organization.timezone` em IANA, tolerância de ±60 s com NTP obrigatório, e a separação entre bloquear (imediato) e alertar (confirmado em ~2 s). |
| [**ADR-0013**](../../docs/adr/0013-idempotencia-da-ingestao-de-auditoria.md) | Idempotência da ingestão | `event_id` em UUID v7 gerado quando o evento **ocorre**, resposta `202` com `duplicates` em vez de `409` no reenvio idêntico, **`409 conflito_integridade` quando o conteúdo canônico difere** (item B-007), e por que o contrato foi refinado para `1.2.0` em vez de ganhar um `v2`. |

## Project Structure

### Documentation (this feature)

```text
specs/001a2-endurecimento-fronteira/
├── plan.md · spec.md · research.md · data-model.md · quickstart.md
├── contracts/
│   ├── probe-v1.yaml            # LEGADO DEPRECIADO — 1.1.0, preservado inalterado
│   ├── probe-v2.yaml            # NOVO — 2.0.0, vigente: sem preflight, worker sem cofre
│   ├── audit-ingest-v1.yaml     # ingestão de evento originado no worker (1.2.0)
│   ├── product-api-v1-1a2.yaml  # NOVO — rotas que o 1A.2 acrescenta e estende
│   └── rbac-matrix-1a2.md       # NOVO — células das ações novas, com webhook.manage
└── checklists/{requirements.md, quality.md}
```

`tasks.md` **não** é gerado por este comando.

### Source Code (repository root)

O que já existe do 1A.1 permanece; abaixo, apenas o que este incremento acrescenta ou toca.

```text
apps/
├── web/                              # existente — recebe acréscimos
│   ├── app/
│   │   ├── (org)/
│   │   │   ├── saude/                # + worker e trilha no painel (FR-039)
│   │   │   └── alertas/              # NOVO — alertas e estado de entrega
│   │   └── api/
│   │       ├── internal/
│   │       │   └── audit-ingest/     # NOVO — ingestão sob mTLS (FR-019)
│   │       ├── preflight/            # NOVO — resolve na aplicação, sem chamar o worker (FR-035)
│   │       ├── alerts/               # NOVO — lista, reconhece e resolve (FR-043)
│   │       ├── webhooks/             # NOVO — destino de alerta, webhook.manage
│   │       └── retention-policies/   # + sobrescrita por tipo (FR-017)
│   └── lib/
│       ├── alerting/                 # NOVO — painel, webhook, backoff, estado
│       ├── retention/                # NOVO — política por tipo, prevalece o maior
│       ├── identity/                 # NOVO — verifica service_identity e assina a claim
│       └── auth/session.ts           # B-002 — consolidar ou remover switchScope
└── worker/                           # NOVO — segundo runtime, Python 3.12
    ├── netops_worker/
    │   ├── identity/                 # cadeia mTLS + validação da claim recebida
    │   ├── ingest/                    # emissão de evento + retenção e reenvio
    │   └── health/                    # estado exposto ao painel da aplicação
    ├── tests/                        # pytest
    └── pyproject.toml

db/migrations/                        # retenção por tipo; estado de entrega de webhook
deploy/host-firewall/                 # NOVO — política de egress do worker (nftables),
                                      #        roteiro de validação e ambiente homologado
deploy/compose/
├── pki/                              # NOVO — autoridade interna, emissão e rotação
├── worker.Dockerfile                 # NOVO — imagem do worker, versionado como o web.Dockerfile
└── docker-compose.yml                # + serviço worker, + certificados montados SOMENTE LEITURA
docs/adr/                             # + 0010, 0011, 0012
docs/runbooks/                        # NOVO — runbook de indisponibilidade da trilha
```

**Structure Decision**: `apps/worker` nasce como pacote Python independente, com `pyproject.toml`
próprio e testes próprios — não é subpasta da aplicação nem compartilha `node_modules`. Isso concretiza
a estrutura de dois runtimes que o ADR-0002 já previa e que o 1A.1 deixou pendente por não ter o que
colocar lá.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Segundo runtime (Python) e quarto serviço | O produto precisa de Nornir/NAPALM, que são Python, e a fronteira autenticada precisa existir antes deles. Criá-la agora, sem execução contra equipamento, é o momento de menor risco: o worker nasce fazendo pouco, e o pouco que faz é verificável. | Manter tudo em TypeScript exigiria reimplementar ou fazer ponte para Nornir/NAPALM depois — trocar um runtime a mais hoje por uma reescrita amanhã. |
| PKI interna com emissão e rotação de certificado | FR-032 exige autenticação mútua com autoridade da instalação. Sem PKI, "mTLS" seria certificado autoassinado compartilhado, que não distingue identidade e não revoga. | Segredo compartilhado entre os serviços seria mais simples e não sobreviveria ao primeiro vazamento: qualquer processo com o segredo viraria o worker. |
| Fila local durável no worker | FR-019 proíbe o worker de acessar o banco, e FR-021 exige que ele retenha e reenvie eventos quando a ingestão está fora. As duas juntas obrigam a um armazenamento local. | Descartar evento quando a ingestão está fora perderia exatamente a recusa que mais importa — identidade forjada durante uma indisponibilidade. |
| Webhook como saída de rede iniciada pela plataforma | FR-043 exige alerta na primeira ocorrência, e alerta que só existe no painel não acorda ninguém às 3h. | Só painel deixaria a indisponibilidade da trilha invisível fora do horário — e a trilha é o teto da disponibilidade de tudo. Integração direta com ITSM/Slack/Teams foi rejeitada para este incremento por multiplicar contratos externos antes de o mecanismo estar provado. |

**Herdado do 1A.1 sem reconstrução**: RLS por par organização+ambiente, RBAC negado por padrão, trilha
append-only transacional, cofre sem caminho de leitura, sondagem de persistência, descarte
administrativo e linha de base de desempenho.

## Riscos — decididos em 2026-08-27

Os três riscos que este plano abriu foram endereçados por decisão, e viram critério de aceite na
geração de tarefas:

1. **Relógio fora de sincronia** → tolerância de **±60 s**, NTP como pré-requisito de instalação, e
   estado de **tempo/NTP** próprio na superfície de saúde, distinto de falha de certificado. As duas
   causas exigem ações diferentes (ADR-0012).
2. **Sondagem em falha transitória** → **bloquear é imediato, alertar é confirmado**: a primeira falha
   para as operações críticas na hora, e a sondagem repete em ~2 s antes de alertar. Atende FR-043 na
   primeira ocorrência confirmada, sem falso positivo a cada reconexão de pool (ADR-0012).
3. **Fila do worker saturada** → **falha fechada** ao atingir 10.000 eventos ou 100 MB, com alerta
   preventivo aos 80% e **nunca** descarte silencioso (ADR-0010).

5. **Garantia verificada só no papel** → a política de isolamento pode existir, carregar e falhar
   fechada sem que ninguém jamais tenha visto o bloqueio acontecer, se a máquina de quem desenvolve for
   o ambiente não homologado. Endereçado por **T191–T193**: host Linux dedicado, roteiro de ponta a
   ponta com limpeza garantida, e o gate de CI desenhado (implementado quando houver repositório
   remoto). O risco não é teórico — foi o que aconteceu em 2026-08-27.

4. **Isolamento de rede que só separa o nome** → medido em 2026-08-27: redes separadas do Compose não
   bloqueiam alcance **por IP**, e `internal: true` não corrige. A garantia passa a vir de **política de
   firewall no host**, com teste de aceitação que tenta por nome **e** por endereço, e matriz de
   ambientes homologados (ADR-0010, T187–T189). Enquanto isso não estiver de pé, a Subfase 1.1 não
   converge.

Resta um risco sem decisão porque não precisa de uma agora, e vale registrado: **um worker por
instalação é gargalo se o volume crescer**. Não é o caso do piloto, e o desenho não fecha a porta —
identidade por certificado e deduplicação por `event_id` já tornam vários workers viáveis quando for
necessário.

## Constitution Check — reavaliação pós-desenho

Refeita depois de `research.md`, `data-model.md` e `quickstart.md`. Nada mudou de PASS para outro
estado, mas três pontos ficaram mais nítidos e merecem registro:

**Princípio I** — o webhook (D2) introduz saída de rede, e o desenho respondeu com três barreiras:
allowlist de destino por par organização+ambiente, payload sanitizado pela mesma lista de permissão da
trilha, e `secret_ref` no cofre em vez de segredo no banco. `error_kind` classificado em vez de
mensagem crua evita que o texto de um destino externo entre no nosso armazenamento.

**Princípio II** — `service_identity` **não** carrega `org_id`, e isso é deliberado: identidade de
serviço é da instalação, e amarrá-la a um tenant convidaria ao erro de deduzir escopo da identidade —
exatamente o que FR-020 proíbe. Em troca, a tabela fica fora da RLS, com apenas `SELECT` para o papel
da aplicação e gestão administrativa.

**Princípio III** — a regra "prevalece o prazo mais longo" precisa ser invariante do banco ou teste,
não disciplina de quem escreve a consulta. O `data-model.md` diz isso explicitamente porque uma
sobrescrita que encurta seria retenção usada para contornar imutabilidade (SR-009).

Uma tensão que o desenho expôs e a implementação precisa resolver: **o alerta de indisponibilidade da
trilha não pode depender da trilha**. Se ela está fora, gravar o alerta nela seria circular. Por isso
`alert` é tabela própria, e o evento de auditoria correspondente entra quando a trilha voltar — com a
lacuna de tempo evidente, como pede o Edge Case da spec.

## Artefatos gerados

| Artefato | Estado |
|---|---|
| [research.md](./research.md) | Fase 0 — quatro decisões (D1 a D4) e cinco questões abertas |
| [data-model.md](./data-model.md) | Fase 1 — quatro entidades novas, duas estendidas |
| [quickstart.md](./quickstart.md) | Fase 1 — nove cenários de validação |
| [contracts/probe-v1.yaml](./contracts/probe-v1.yaml) | pré-existente, publicado em 26/08 — **legado depreciado** desde 27/08, preservado **inalterado**; sem consumidor novo, e sua remoção é decisão futura de depreciação (ADR-0010) |
| [contracts/probe-v2.yaml](./contracts/probe-v2.yaml) | **NOVO** em 27/08 — contrato vigente do worker, sem preflight; `probe-v1` preservado como legado depreciado (ADR-0010) |
| [contracts/audit-ingest-v1.yaml](./contracts/audit-ingest-v1.yaml) | **refinado para 1.2.0** em 27/08 — formato do `event_id` e resposta idempotente (1.1.0), mais `payload_hash`, `payload_schema_version` e o desfecho `409 conflito_integridade` (1.2.0, item B-007) — ADR-0013 |
| [docs/adr/0010 a 0013](../../docs/adr/) | escritos e aceitos em 27/08 |
| `tasks.md` | **não gerado** — próximo passo é `/speckit.tasks` |
