# Modelo de dados — Saúde de Conectores (1B)

Duas entidades novas. Ambas sob RLS pelo par organização+ambiente, como toda entidade de tenant.

## `connector`

Registro de um Nautobot ou Oxidized do cliente, num ambiente.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, **NOT NULL** | par completo; conector é sempre de um tenant |
| `kind` | text, NOT NULL | `nautobot` ou `oxidized` — domínio fechado |
| `base_url` | text, NOT NULL | HTTPS obrigatório; **sem credencial embutida** |
| `credential_id` | uuid, NOT NULL → `credential` | **do mesmo ambiente**, imposto pelo banco |
| `status` | text, NOT NULL | `ativo` ou `arquivado` |
| `timeout_ms` | integer, NOT NULL, default 5000 | FR-046, configurável por ambiente |
| `consecutive_failures` | integer, NOT NULL, default 0 | FR-045; zera na primeira verificação boa |
| `last_check_at`, `last_state` | timestamptz, text | último resultado, para o painel |

### Invariantes

**Endereço sem credencial embutida** (FR-027). `CHECK` recusando `@` na autoridade e parâmetros de
autenticação na query. Um endereço como `https://user:senha@host/` guardaria segredo em texto claro
numa coluna comum — e a coluna não tem como saber que aquilo é segredo.

**HTTPS obrigatório.** Verificação de saúde em texto claro diz a quem escuta qual sistema o cliente
usa, onde ele fica e quando falha.

**Credencial do MESMO ambiente**, imposto por chave estrangeira composta contra
`credential (id, org_id, environment_id)`. Um `where` na aplicação seria disciplina; aqui é
propriedade do banco — e a spec traz o caso como edge case explícito.

## `connector_check`

Resultado de uma verificação. Sujeito à política de retenção por tipo do 1A.

| Campo | Tipo | Notas |
|---|---|---|
| `id` | uuid, PK | |
| `org_id`, `environment_id` | uuid, **NOT NULL** | |
| `connector_id` | uuid, NOT NULL → `connector` | |
| `state` | text, NOT NULL | os **sete** estados de FR-029, domínio fechado |
| `checked_at` | timestamptz, NOT NULL, default now() | |
| `duration_ms` | integer, NOT NULL | FR-046 |
| `sanitized_error` | text | **já sanitizado no worker** (SR-016); nulo quando `disponivel` |
| `correlation_id` | text, NOT NULL | |

### Invariantes

**Sete estados como domínio fechado** (ADR-0017). Um oitavo exige migração — que é onde a discussão
deve acontecer, e não num `text` livre que aceita qualquer coisa.

**`sanitized_error` só existe quando não é `disponivel`**, e o contrário também: um sucesso com
mensagem de erro seria contradição gravada.

**O conector arquivado preserva seu histórico.** A verificação em andamento quando o conector é
removido conclui e é registrada como referente ao registro anterior (edge case da spec) — por isso a
remoção é **arquivamento**, não `DELETE`.

## O que estas entidades NÃO guardam

- **Valor de credencial.** Nem cifrado, nem hash, nem fragmento. O conector referencia; o cofre
  guarda; a exceção da ADR-0016 resolve em memória e descarta.
- **Corpo bruto da resposta do conector.** O que sobra do erro é o texto sanitizado na origem.
- **Inventário, configuração ou backup.** A superfície é de diagnóstico (FR-031), e a ausência é
  verificada por contrato.
