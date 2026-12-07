# Fase 1 — Modelo de Dados

**Feature**: Cadastro Seguro de Dispositivos Multivendor · **Data**: 2026-08-25

**Revisão 4 — 2026-08-26** — 1A dividido em 1A.1 e 1A.2 (ADR-0005 rev.4). Este modelo cobre o
**1A.1**. `audit_trail_probe` migrou para o 1A.2 com a sondagem que o exige. `connector` e `connector_check_result` migraram para o 1B; `allowed_destination` e
`consumed_job_id` para o Incremento 2; `device`, `vendor_platform`, `validation_attempt`,
`discovery_result` e `discrepancy` também. Todas preservadas nos commits `4f772e5`, `6439ae0` e
`2e23e56`. `audit_log` mantém o **escopo de sistema** do ADR-0007.

Regras transversais, aplicáveis a **todas** as entidades abaixo:

- Toda tabela do domínio possui `org_id` **e** `environment_id`, com política de Row-Level Security que
  a restringe simultaneamente a `app.current_org` e `app.current_env` (R4, SR-001, FR-002). Não existe
  tabela de domínio sem os dois. As exceções são `organization`, `environment`, `operational_unit`,
  `user` e `user_membership`, que definem ou atravessam o próprio escopo e têm política própria.
- `operational_unit_id` é opcional onde aplicável (FR-003). Não é fronteira de isolamento: filtra e
  restringe, mas nunca substitui `org_id` e `environment_id`.
- Toda tabela possui `id`, `created_at`, `created_by`, `updated_at`, `updated_by`, exceto
  `audit_log`, que é somente-adição e só tem `created_at` e `actor_id`.
- Nenhuma coluna, em nenhuma tabela, armazena valor de segredo (SR-002, FR-015).
- Remoção definitiva não existe no domínio: o caminho é arquivar ou revogar.

---

## organization

Cliente. Primeiro nível de isolamento.

| Campo | Tipo | Regra |
|---|---|---|
| `id` | identificador | — |
| `name` | texto | obrigatório, único na instalação |
| `slug` | texto | obrigatório, único, usado no caminho do cofre |
| `retention_days` | inteiro | padrão 90; política padrão, detalhada em `retention_policy` |
| `freshness_limit_hours` | inteiro | padrão 24; consumido pelo Incremento 2 para sinalizar resultado obsoleto |
| `status` | enum | `ativa`, `suspensa` |

Relações: possui um ou mais `environment` (ao menos um, obrigatório), zero ou mais
`operational_unit`, e muitos `user_membership`.

---

## environment

Recorte operacional dentro da organização e **segundo nível de isolamento** (FR-002).

| Campo | Tipo | Regra |
|---|---|---|
| `org_id` | referência | — |
| `id` | identificador | — |
| `name` | texto | obrigatório, único na organização; ex.: produção, homologação, laboratório |
| `slug` | texto | obrigatório, único na organização, compõe o caminho do cofre |
| `kind` | enum | `producao`, `homologacao`, `laboratorio`, `outro` — informativo, para rotulagem de risco na interface |
| `status` | enum | `ativo`, `arquivado` |

Regras: organização sem nenhum ambiente ativo bloqueia todo cadastro de credencial e de destino.
Credencial, destino e auditoria pertencem a exatamente um ambiente e não se movem entre ambientes.

---

## operational_unit

Agrupamento de ativos conforme a estrutura do cliente. Opcional (FR-003).

| Campo | Tipo | Regra |
|---|---|---|
| `org_id` | referência | pertence à organização, atravessa ambientes |
| `id` | identificador | — |
| `name` | texto | obrigatório, único na organização |
| `status` | enum | `ativa`, `arquivada` |

Regras: remover ou arquivar uma unidade **não** remove os ativos associados — eles ficam sem unidade.
Serve como critério de busca e como restrição adicional de acesso (FR-004).

---

## user

Pessoa que acessa a plataforma. Único registro **sem** `org_id`, porque um usuário pode pertencer a
mais de uma organização; o vínculo mora em `user_membership`.

| Campo | Tipo | Regra |
|---|---|---|
| `id` | identificador | — |
| `login` | texto | obrigatório, único, normalizado |
| `password_hash` | texto | Argon2id (R6); nunca retornado por nenhuma leitura |
| `status` | enum | `ativo`, `desativado` |
| `failed_attempts` | inteiro | alimenta o bloqueio progressivo de FR-005 |
| `locked_until` | instante | nulo quando não bloqueado |

Regras: FR-005 — mensagem de falha idêntica para login inexistente e segredo incorreto.
SR-012 — não existe caminho de leitura do segredo do usuário; apenas redefinição.

---

## user_membership

Vínculo de um usuário com uma organização, carregando o perfil.

| Campo | Tipo | Regra |
|---|---|---|
| `org_id` | referência | — |
| `user_id` | referência | — |
| `environment_id` | referência | o perfil vale para este ambiente |
| `role` | enum | `admin_plataforma`, `gestor`, `engenheiro`, `analista_noc`, `leitor` |
| `unit_restriction` | lista de referência | opcional; quando presente, limita o acesso às unidades listadas |

Regras: a tripla (`org_id`, `environment_id`, `user_id`) é única — um perfil por ambiente (FR-008).
O mesmo usuário pode ser `engenheiro` no laboratório e `leitor` em produção. FR-009 — a remoção é
recusada quando deixaria a organização sem nenhum `admin_plataforma` em nenhum ambiente.

---

## session

Acesso autenticado. Sempre vinculado a exatamente uma organização ativa (SR-011).

| Campo | Tipo | Regra |
|---|---|---|
| `id` | identificador | referenciado pelo cookie; nunca exposto em URL |
| `user_id` | referência | — |
| `active_org_id` | referência | organização ativa da sessão |
| `active_env_id` | referência | ambiente ativo da sessão; par com `active_org_id` (SR-010) |
| `expires_at` | instante | inatividade configurável (FR-007) |
| `revoked_at` | instante | preenchido na desativação do usuário ou no logout |

**Transições**: `ativa` → `expirada` (inatividade) · `ativa` → `revogada` (logout, desativação do
usuário, troca de organização **ou de ambiente**, que emite nova sessão).

---

## credential

Referência a um segredo guardado no cofre. **Nunca** o segredo.

| Campo | Tipo | Regra |
|---|---|---|
| `org_id`, `environment_id` | referências | — |
| `operational_unit_id` | referência | opcional (FR-003) |
| `id` | identificador | — |
| `alias` | texto | obrigatório, único no ambiente; é o que o operador vê |
| `auth_method` | enum | `ssh_password`, `ssh_key`, `api_token` (FR-026) |
| `vault_path` | texto | `netops/{org.slug}/{environment.slug}/credentials/{id}` (R3) |
| `vault_version` | inteiro | incrementado a cada rotação; no Incremento 2 passa a governar a validade dos vereditos |
| `owner_user_id` | referência | responsável exibido (FR-016) |
| `status` | enum | `ativa`, `revogada` |
| `rotated_at` | instante | nulo até a primeira rotação |

**Transições**: `ativa` → `ativa` com `vault_version` incrementado (rotação, FR-025) ·
`ativa` → `revogada` (revogação, após a qual deixa de ser selecionável para novos vínculos).

Regras: FR-022 — criação em escrita única, apenas `admin_plataforma` e `engenheiro`.
SR-007 e SR-008 — não existe leitura do valor por nenhum perfil; para mudar o segredo, rotaciona-se.
O efeito da rotação sobre vereditos de conectividade pertence ao Incremento 2 (FR-009 de lá): aqui a
versão é incrementada e registrada, e nada mais depende dela ainda.

---

## retention_policy

Prazo padrão da organização (FR-016). A sobrescrita por tipo de dado entra com o 1A.2.

| Campo | Tipo | Regra |
|---|---|---|
| `org_id` | referência | — |
| `scope_kind` | enum | `audit_event` apenas no 1A.1; `session` e `execution_log` entram com o 1A.2 |
| `event_type` | enum | nulo significa **a política padrão para aquele `scope_kind`** |
| `retention_days` | inteiro | prazo aplicável |
| `justification` | texto | obrigatório em sobrescrita: exigência regulatória, contratual ou operacional |

Regra decisiva: quando mais de um prazo se aplica a um registro, **prevalece o mais longo**. Uma
sobrescrita com prazo menor que o padrão não encurta a retenção — do contrário ela viraria caminho
oblíquo para apagar registro antes da hora. Toda alteração de política é auditada.

No 1A.1 existe apenas o prazo padrão da organização para eventos de auditoria (FR-016). A sobrescrita
por tipo e a cobertura de sessões e registros de execução entram com o 1A.2 (FR-017, FR-018 de lá).

---

## audit_log

Trilha somente-adição. `UPDATE` e `DELETE` revogados no papel da aplicação, mais trigger de bloqueio
(R5, FR-012).

| Campo | Tipo | Regra |
|---|---|---|
| `id` | identificador | sequencial |
| `org_id` | referência | — |
| `environment_id` | referência | nulo em eventos anteriores à seleção de ambiente e em **escopo de sistema** |
| `scope_origin` | enum | fixo em `verificado` no 1A.1; `sistema` entra com a ingestão do 1A.2 |
| `actor_id` | referência | nulo apenas em login falho de identificador inexistente |
| `action` | enum | cobre os eventos de FR-012, mais `audit_retention_discard` (FR-016) |
| `target_type`, `target_id` | texto, identificador | recurso afetado |
| `outcome` | enum | `permitido`, `negado`, `sucesso`, `falha` |
| `params_masked` | documento | parâmetros já redigidos (FR-011) |
| `correlation_id` | texto | — |
| `occurred_at` | instante | com fuso |
| `retention_until` | instante | derivado do prazo padrão da organização; imutável até vencer (FR-016) |
| `discard_metadata` | documento | presente apenas em `audit_retention_discard` |

**Transação compartilhada (FR-047)**

O registro é gravado na **mesma transação** da operação que ele descreve. Falha ao gravar reverte a
operação inteira. É o que dá falha fechada por construção no 1A.1, sem sondagem nem alerta: não existe
caminho em que a operação tenha sucesso e o registro dela não exista.

A extensão dessa garantia a eventos originados fora do processo — as recusas do worker — exige o
endpoint de ingestão e o escopo de sistema, e por isso pertence ao 1A.2.

**Regras de imutabilidade e descarte (FR-016, SR-004)**

O papel da aplicação tem `INSERT` e `SELECT`; `UPDATE` e `DELETE` são revogados, com trigger de
bloqueio como segunda barreira. Um registro é imutável até `retention_until`.

Vencido o prazo, o descarte é executado por papel administrativo separado — nunca pelo papel da
aplicação — e **grava na própria trilha** um evento `audit_retention_discard` cujo `discard_metadata`
contém: período abrangido, quantidade de registros descartados, política de retenção aplicada, motivo,
executor e data. Esse evento é ele próprio imutável e tem `retention_until` nulo: **não é elegível a
descarte**, para que a trilha nunca perca a evidência do que saiu dela.

Não existe edição nem exclusão manual de registro por nenhum perfil e por nenhum caminho — não é uma
negativa de autorização, é ausência de operação.

Demais regras: SR-014 — registro de negativa não revela atributo do recurso negado. FR-015 —
exportação por período, usuário, ação e ambiente é ela própria auditada, restrita aos ambientes a
que o usuário tem acesso.
