# Data Model — Endurecimento e Fronteira de Execução (1A.2)

**Data**: 2026-08-27 · **Fase 1** do [plan.md](./plan.md)

Este incremento **não redesenha** o modelo do 1A.1. Ele acrescenta quatro entidades e estende duas.
Tudo que já existe — `organization`, `environment`, `operational_unit`, `app_user`,
`user_membership`, `session`, `credential`, `audit_log`, `retention_policy` — permanece como está.

---

## Entidades novas

### 1. `service_identity` — identidade de serviço autorizada

Sustenta FR-033 e SR-005: o worker verifica quem chama **antes** de qualquer trabalho, e o escopo de um
evento ingerido vem dessa verificação, nunca da alegação do remetente.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid | |
| `name` | text, único | nome da identidade, como aparece no certificado |
| `subject_dn` | text, único | *distinguished name* do certificado emitido pela CA interna |
| `fingerprint_sha256` | text, único | impressão do certificado corrente |
| `status` | text | `ativa` \| `revogada` — revogada nunca volta, como credencial |
| `authorized_actions` | text[] | mínimo privilégio: o que esta identidade pode pedir |
| `created_at`, `revoked_at` | timestamptz | |

**Sem `org_id`.** Identidade de serviço é da **instalação**, não de um tenant: o mesmo worker atende
todas as organizações, e é justamente por isso que o escopo do evento vem da verificação e não do
certificado. Amarrar identidade a organização convidaria ao erro de deduzir escopo da identidade.

**Quem consulta esta tabela é a APLICAÇÃO, nunca o worker** (ADR-0010). O worker não acessa o banco
(FR-019): ele valida a cadeia mTLS e a claim interna assinada que a aplicação emite depois de verificar
aqui `subject_dn`, `fingerprint_sha256`, `status` e `authorized_actions`. A primeira redação deste
documento deixava isso ambíguo, e a ambiguidade colidia com FR-019.

**Não está sob RLS**, e a razão precisa estar escrita: a tabela é consultada no caminho de verificação,
antes de existir escopo. Em compensação, o papel da aplicação tem apenas `SELECT` — a inclusão e a
revogação de identidade são administrativas, sob papel dono, por **script versionado** (registrar,
revogar, listar), como o provisionamento de organização.

**Emitir o certificado não basta.** Uma identidade sem linha aqui é recusada pela fronteira,
corretamente e sem que ninguém entenda por quê. O registro é parte da instalação, não detalhe posterior.

---

### 2. `webhook_endpoint` — destino de alerta por par organização+ambiente

Sustenta a decisão D2. **Sob RLS** pelo par, como toda entidade de tenant — o alerta de um cliente não
pode alcançar o endpoint de outro, e a política do banco é o que garante isso, não um `where`.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid | |
| `org_id`, `environment_id` | uuid | escopo — o par, como manda o Princípio II |
| `url` | text | HTTPS obrigatório; validado contra allowlist (ADR-0011) |
| `secret_ref` | text | referência no cofre para assinar o payload — **nunca o valor** |
| `status` | text | `ativo` \| `desativado` |
| `timeout_ms` | integer | limite por tentativa |
| `max_attempts` | integer | teto de tentativas antes de desistir |
| `created_at`, `updated_at` | timestamptz | |

`secret_ref` segue a regra do 1A.1: o segredo de assinatura vive no cofre, e o banco guarda o caminho.
Se um dia alguém precisar rotacioná-lo, é rotação — nunca leitura.

---

### 3. `alert` — ocorrência de alerta

Sustenta FR-043. Um alerta nasce no painel; a entrega por webhook é consequência, não a coisa em si.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid | |
| `org_id`, `environment_id` | uuid, nulos permitidos | **nulos** quando é alerta de escopo de sistema |
| `component` | text | `trilha` \| `cofre` \| `worker` \| `banco` |
| `severity` | text | `critico` \| `atencao` |
| `state` | text | `aberto` \| `reconhecido` \| `resolvido` |
| `audit_pending` | boolean | `true` enquanto o evento de auditoria correspondente não pôde ser gravado |
| `audit_event_id` | text, nulo | UUID v7 do evento na trilha, quando drenado — mesmo mecanismo do ADR-0013 |
| `runbook_ref` | text | referência ao runbook — FR-043 exige que o alerta aponte um |
| `first_seen_at`, `resolved_at` | timestamptz | |
| `correlation_id` | text | costura com a trilha e o log |

**Somente-adição para o estado inicial**; a transição para `reconhecido` e `resolvido` é permitida e
auditada — diferente da trilha, um alerta descreve situação em curso, e situação muda.

A indisponibilidade da trilha gera alerta **na primeira ocorrência** (FR-043). Isso cria uma tensão que
a implementação precisa resolver com cuidado: se a trilha está fora, o próprio registro do alerta não
pode depender dela. O alerta é gravado em tabela própria, e o evento de auditoria correspondente entra
quando a trilha voltar.

**A drenagem é parte do desenho, não consequência automática.** Sem um processo que leve os alertas
`audit_pending` à trilha depois da recuperação, todo alerta de indisponibilidade ficaria
permanentemente fora dela — e o período em que a plataforma esteve cega seria justamente o que a trilha
não registra. A drenagem:

- é **idempotente**, pelo mesmo `event_id` UUID v7 do ADR-0013 — gerado quando o alerta **ocorre**, não
  quando é drenado, senão cada tentativa produziria um id novo;
- grava na **mesma transação** que limpa `audit_pending` (FR-047), para que não exista estado em que o
  evento está na trilha e o alerta ainda se diz pendente, nem o contrário;
- deixa a **lacuna temporal evidente** na consulta: o alerta drenado carrega o intervalo em que a
  trilha esteve fora. Apresentá-lo como qualquer outro esconderia o período que o operador precisa
  investigar — uma trilha sem buraco aparente, mas com buraco real, é pior que uma lacuna visível.

---

### 4. `webhook_delivery` — estado de entrega

Sustenta "entrega auditável" e "estado de entrega" de D2. Quem investiga um alerta perdido precisa
saber se ele saiu, falhou, ou ainda está tentando.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid | |
| `alert_id` | uuid | |
| `endpoint_id` | uuid | |
| `attempt` | integer | 1, 2, 3… |
| `state` | text | `pendente` \| `entregue` \| `falhou` \| `desistiu` |
| `http_status` | integer, nulo | nulo em timeout ou erro de rede |
| `error_kind` | text, nulo | `timeout` \| `rede` \| `tls` \| `recusado` — **classificado, nunca a mensagem crua** |
| `attempted_at`, `next_attempt_at` | timestamptz | backoff |

`error_kind` é categoria, não texto do erro: a mensagem crua de um destino externo pode conter o que
esse destino resolveu ecoar, e isso não entra no nosso banco.

---

## Entidades estendidas

### `retention_policy` — sobrescrita por tipo de dado

FR-017 e FR-018. Hoje a tabela tem uma linha por organização, com `scope_kind` fixo em `audit_event`.
O `CHECK` que o prende a esse valor sai, e a chave primária passa a ser o par `(org_id, scope_kind)`.

| `scope_kind` | Cobre |
|---|---|
| `audit_event` | trilha de auditoria — já existe |
| `session` | sessões encerradas |
| `alert` | alertas **reconhecidos ou resolvidos** — os abertos nunca vencem |

`execution_record` **não entra neste incremento**. A entidade nasce com a execução contra equipamento,
no Incremento 2; declarar política de retenção sobre dado que não existe seria expurgo sem sujeito, e o
teste correspondente não teria o que exercitar. A chave `(org_id, scope_kind)` acomoda o valor novo
quando ele chegar, sem migração de forma.

**A regra que não pode ser invertida**: quando mais de um prazo se aplica, **prevalece o mais longo**
(FR-017). Uma sobrescrita com prazo menor que o padrão **não encurta** a retenção — retenção não é meio
de contornar imutabilidade (SR-009). Isso precisa ser função no banco ou invariante testada, não
disciplina de quem escreve a consulta.

### `audit_log` — identificador de evento externo e integridade do reenvio

ADR-0013. Sustenta a deduplicação de reenvio e a recusa de conflito (FR-021).

| Campo | Tipo | Notas |
|---|---|---|
| `event_id` | text, único, **nulo permitido** | UUID v7 gerado pelo worker. **Nulo** para eventos originados na aplicação, que nascem dentro da transação e não têm reenvio. |
| `payload_hash` | text, **nulo permitido** | SHA-256 em hexadecimal minúsculo da **forma canônica** do evento, calculado sobre o que seria gravado — depois da lista de permissão por ação, e com `event_id` excluído. Nulo junto com `event_id`. |
| `payload_schema_version` | text, **nulo permitido** | versão da forma canônica sob a qual o hash foi calculado. Nulo junto com `event_id`. |

Índice **parcial** (`WHERE event_id IS NOT NULL`): a maioria das linhas vem da aplicação e não tem o
campo, então indexar todas custaria sem servir a ninguém.

UUID v7 e não v4 porque é ordenável por tempo — inserções ficam na cauda do índice em vez de
espalhadas, e o formato coincide com o `correlation_id` que o 1A.1 já usa.

**Por que o hash é coluna e não comparação de objeto**: decidir entre reenvio e conflito exige comparar
o conteúdo persistido com o que chegou. Comparar os objetos obrigaria a ler a linha de volta e
reconstruí-la; o hash resolve em uma coluna, e a comparação vira igualdade de texto.

**A comparação só acontece dentro da mesma `payload_schema_version`.** Hashes calculados sob versões
diferentes da forma canônica **não são comparáveis**, e tratá-los como diferentes produziria conflito
falso em massa durante uma atualização, quando os dois lados rodam versões distintas por algum tempo.
Versão divergente é tratada como reenvio idêntico (ADR-0013, resposta de CHK001 para a ingestão).

**Os três campos são nulos para eventos originados na aplicação**, que nascem dentro da transação da
operação que registram: não há reenvio, e portanto não há conflito possível.

---

### `organization` — fuso horário

D3 depende de um dado que hoje não existe: a janela 8x5 é "no fuso configurado do cliente", e
`organization` não tem esse campo.

| Campo | Tipo | Notas |
|---|---|---|
| `timezone` | text, **NOT NULL**, padrão `America/Sao_Paulo` | identificador IANA; validado contra `pg_timezone_names` |

**Obrigatório**, com padrão para as organizações existentes na migração. IANA e não deslocamento fixo:
horário de verão é resolvido pelo banco de dados de fusos, e um `-03:00` fixo erraria metade do ano em
alguns lugares.

Alteração exige `org.update` e é **auditada** (ADR-0012). Vale **prospectivamente** — métricas já
medidas guardam a janela e o fuso vigentes na medição, e não são recalculadas. Recalcular
reinterpretaria o passado, e um período que estava dentro da meta poderia sair dela por uma mudança de
sede.

---

### 5. `maintenance_window` — janela de manutenção declarada (B-014)

ADR-0012 diz que manutenção aprovada é "declarada **antes**, com início, fim e responsável", e
excluída do cálculo de disponibilidade. A regra existia; o lugar de guardar as declarações, não —
e sem ele toda parada planejada contava contra a meta.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, **NOT NULL** | par completo; **não** aceita escopo de sistema |
| `starts_at`, `ends_at` | timestamptz, NOT NULL | `CHECK (ends_at > starts_at)` |
| `declared_at` | timestamptz, NOT NULL, default `now()` | |
| `declared_by` | uuid → `app_user` | quem respondeu pela decisão |
| `reason` | text, NOT NULL | janela sem motivo é exclusão sem justificativa |

**A declaração prévia é invariante do BANCO**: `CHECK (declared_at <= starts_at)`. Deixá-la só na
aplicação repetiria o erro que a migração 0016 corrigiu — invariante que depende de disciplina de
quem escreve a consulta não é invariante. Excluída retroativamente, a manutenção vira desculpa.

**Sem escopo de sistema, de propósito.** Uma parada da instalação inteira é outro assunto; aceitá-la
aqui daria a um tenant o poder de excluir indisponibilidade global — o alerta de sistema não é dele,
e a métrica de sistema também não.

**RLS pelo par**, como toda entidade de tenant. A janela de A não pode aparecer no cálculo de B.

**Janelas sobrepostas são permitidas.** Duas equipes declarando manutenções que se cruzam é situação
real, e recusar a segunda obrigaria alguém a editar a primeira — perdendo o registro de quem
declarou o quê. O que **não** pode acontecer é o tempo sobreposto ser descontado duas vezes: o
cálculo varre o período minuto a minuto e pergunta se o instante está em ALGUMA janela, o que torna
a sobreposição inofensiva por construção.

---

### 6. `scheduled_job` — estado do agendador (B-015)

`drenarAlertas` e a retentativa de webhook precisam rodar sozinhas, e a instalação pode ter mais de
uma instância da aplicação. Sem coordenação, todas fariam o mesmo trabalho.

| Campo | Tipo | Notas |
|---|---|---|
| `name` | text, PK | `alert_drain`, `webhook_retry` |
| `next_run_at` | timestamptz, NOT NULL | quando o trabalho fica elegível |
| `locked_until` | timestamptz | vencimento do **lease**; nulo = livre |
| `locked_by` | text | identificador da instância, para diagnóstico |
| `last_ok_at` | timestamptz | |
| `last_error_kind` | text | categoria fechada, nunca a mensagem crua |
| `consecutive_failures` | integer, NOT NULL, default 0 | alimenta o alerta de falha repetida |

**FORA da RLS**, e é decisão registrada, não esquecimento: é estado da **instalação**, não de tenant.
Submetê-lo ao par o tornaria invisível para o laço, que roda sem sessão e portanto sem par — o mesmo
problema que `probe_scope()` resolveu para a sondagem, e que aqui se evita não criando.

**O papel da aplicação recebe apenas `SELECT` e `UPDATE`.** Sem `INSERT` e sem `DELETE`: as linhas
são criadas pela migração, uma por rotina, e uma rotina nova é mudança de código, não de dado.
**Nenhuma rota de usuário escreve nesta tabela** — não há endpoint que a alcance.

**O lease, e não um lock de sessão**: quando o processo morre, o lease vence e outra instância
assume, sem intervenção. Um advisory lock daria exclusão mútua sem deixar história, e história é o
que se procura quando a drenagem atrasa.

---

## Estado fora do banco

### Fila local do worker

FR-019 proíbe o worker de acessar o banco. FR-021 exige que ele **retenha e reenvie** eventos quando a
ingestão está fora. As duas juntas obrigam a armazenamento local, no próprio contêiner do worker.

Decidido em 2026-08-27 (ADR-0010, Q3):

| Parâmetro | Valor |
|---|---|
| Limite | **10.000 eventos ou 100 MB**, o que ocorrer primeiro |
| Alerta preventivo | ao atingir **80%** da capacidade |
| Ao atingir o limite | **falha fechada** — o worker recusa trabalho novo até drenar |
| Descarte silencioso | **nunca** |

A falha fechada é coerente com o resto da plataforma: sem poder registrar, não opera. Descartar
manteria o worker operante ao custo de perder a recusa de identidade forjada durante a
indisponibilidade — exatamente o cenário que FR-021 existe para cobrir.

**Durabilidade**: a fila sobrevive a reinício do contêiner, senão a retenção não retém nada. Cada
entrada guarda o `event_id` junto com o evento (ADR-0013) — é ele que torna o reenvio seguro depois do
reinício.

---

---

## Estado de saúde — tempo e NTP

ADR-0012, decisão Q1. A superfície de saúde do 1A.1 (`lib/health/probe.ts`) ganha um componente:

| Componente | Estados |
|---|---|
| `tempo` | `ok` \| `deriva` \| `desconhecido` |

`deriva` quando o desvio entre os relógios dos serviços passa de **±60 s**. É estado **próprio**,
distinto de falha de certificado: com mTLS, relógio adiantado produz "certificado ainda não válido", e
apresentar as duas causas igual mandaria o operador renovar um certificado válido enquanto o problema é
NTP.

---

## Invariantes que atravessam o modelo

1. **O worker não lê o banco, e não deduz permissão do corpo.** Escopo e ações permitidas chegam a ele
   apenas pela claim interna assinada, cuja assinatura, expiração e audiência ele valida (ADR-0010).
2. **Escopo de evento ingerido vem da verificação** (FR-020, SR-005), feita **pela aplicação** contra
   `service_identity`. Divergência entre alegado e verificado grava em escopo de sistema **com a
   divergência anotada** — nunca no escopo alegado.
3. **`org_id` e `environment_id` nulos em `alert` e `audit_log` significam escopo de sistema**, e não
   "escopo desconhecido". A diferença precisa ser legível para quem consulta.
4. **Nenhuma tabela nova guarda valor de segredo.** `webhook_endpoint.secret_ref` é caminho;
   `service_identity.fingerprint_sha256` é impressão pública. SR-008 do 1A.1 continua íntegro.
5. **Retenção nunca encurta.** Vale para toda sobrescrita, em todo tipo de dado.
6. **`event_id` é gerado quando o evento OCORRE**, não quando é enviado. Gerar no envio faria cada
   tentativa produzir um id novo, e a deduplicação nunca funcionaria (ADR-0013).
7. **Todo alerta acaba na trilha.** `audit_pending` é estado transitório, não destino: a drenagem
   idempotente o zera, e a lacuna temporal fica legível na consulta.
8. **Métricas de disponibilidade guardam a janela e o fuso vigentes na medição.** Uma mudança futura de
   janela ou de fuso não reinterpreta o que já foi medido.
