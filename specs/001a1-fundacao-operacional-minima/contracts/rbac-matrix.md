# Matriz de Permissão — fonte única de FR-010 (Incremento 1A.1)

**Feature**: Cadastro Seguro de Dispositivos Multivendor · **Data**: 2026-08-25

Esta tabela é o **contrato executável** do controle de acesso. A implementação em
`apps/web/lib/rbac` deriva dela e os testes de autorização a percorrem inteira: para cada célula
`—`, existe um caso negativo que exige negativa registrada (SR-012).

**Escopo (FR-008, FR-002)**: o perfil é atribuído por **par organização e ambiente**. A tabela abaixo
descreve as permissões dentro do ambiente ativo da sessão. O mesmo usuário pode ser Engenheiro no
laboratório e Leitor em produção, e as permissões não se somam entre ambientes.

**Negado por padrão (FR-009)**: ação ausente desta tabela é negada para todos os perfis. Não existe
perfil implícito, herança entre perfis, nem acúmulo de permissão entre organizações ou ambientes
(SR-011).

Legenda: `✔` permitido · `—` negado

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| **Organização, ambiente e identidade** | | | | | |
| `org.update` — políticas de retenção e frescor | ✔ | — | — | — | — |
| `environment.read` — apenas os ambientes em que tem perfil | ✔ | ✔ | ✔ | ✔ | ✔ |
| `environment.create` / `update` / `archive` | ✔ | — | — | — | — |
| `unit.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `unit.create` / `update` / `archive` | ✔ | — | — | — | — |
| `user.read` — lista usuários e perfis da organização ativa, nunca o segredo (SR-012) · [ADR-0009](../../../docs/adr/0009-acao-user-read-na-matriz-rbac.md) | ✔ | ✔ | — | — | — |
| `user.create` / `user.deactivate` | ✔ | — | — | — | — |
| `membership.assign` / `membership.revoke` | ✔ | — | — | — | — |
| `session.switch_scope` — troca organização e ambiente ativos | ✔ | ✔ | ✔ | ✔ | ✔ |
| **Saúde** | | | | | |
| `health.read` — banco e cofre | ✔ | ✔ | ✔ | ✔ | — |
| **Credenciais** | | | | | |
| `credential.read` — apelido, tipo, responsável, datas | ✔ | ✔ | ✔ | ✔ | ✔ |
| `credential.create` | ✔ | — | ✔ | — | — |
| `credential.rotate` | ✔ | — | ✔ | — | — |
| `credential.revoke` | ✔ | — | ✔ | — | — |
| `credential.reveal` — **não existe para nenhum perfil** (SR-007) | — | — | — | — | — |
| **Retenção** | | | | | |
| `retention.read` — prazo padrão da organização | ✔ | ✔ | ✔ | — | — |
| **Auditoria** | | | | | |
| `audit.read` | ✔ | ✔ | ✔ | — | — |
| `audit.export` | ✔ | ✔ | — | — | — |
| `audit.update` / `audit.delete` — **não existem** (FR-014, SR-004) | — | — | — | — | — |
| `audit.discard` — expurgo por retenção: **não existe na aplicação** (FR-016) | — | — | — | — | — |

### Ações do Incremento 2

`preflight.run`, `audit.ingest`, `audit_trail.probe_read` e `retention.update` pertencem ao
[1A.2](../../001a2-endurecimento-fronteira/spec.md). `connector.*` pertence ao
[1B](../../001b-saude-conectores/spec.md).
`device.*`, `validation.*`, `discovery.*`, `discrepancy.resolve` e `destination.*` pertencem ao
[Incremento 2](../../002-cadastro-validacao-dispositivos/spec.md). Até lá caem na regra de negação por padrão de FR-009: não existem, portanto são negadas para
todos os perfis.

`destination.*` saiu deste incremento junto com a semântica de avaliação: aqui existe apenas o ponto de
extensão de FR-040, que não tem superfície de permissão porque não tem superfície de uso.

## Regras que a tabela sozinha não expressa

1. **Último administrador (FR-011)**: `membership.revoke` e `membership.assign` são recusadas quando
   o resultado deixaria a organização sem nenhum `admin_plataforma`, ainda que o ator tenha a
   permissão.
2. **Escopo sempre presente**: toda ação é avaliada contra `session.active_org_id`. Permissão em uma
   organização não vale em outra (SR-010).
3. **Negativa é registrada e cega (SR-011)**: toda célula `—` produz registro de auditoria com
   `outcome = negado` e resposta que não revela existência, identificador ou atributo do recurso.
4. **Ações inexistentes**: `credential.reveal`, `audit.update`, `audit.delete` e `audit.discard` não
   são ações negadas — elas não têm rota, verbo nem caminho de código. A linha existe aqui para que o
   teste confirme a ausência, não a negativa.
5. **Restrição por unidade operacional (FR-004)**: quando a atribuição de perfil declara unidades, ela
   filtra **em adição** ao escopo de organização e ambiente. Uma unidade nunca amplia permissão — só
   estreita. Perfil sem restrição alcança todas as unidades do ambiente.
6. **Descarte de auditoria (FR-016)**: `audit.discard` está na tabela como linha permanentemente negada
   para deixar explícito que o expurgo por retenção **não é** uma permissão que algum perfil possa
   receber. Ele ocorre por processo administrativo fora da aplicação, com credencial distinta, e deixa
   na trilha um evento imutável do que foi descartado.
7. **Não há worker neste incremento.** A instalação são três serviços — aplicação, banco e cofre — e
   nenhuma permissão desta tabela atravessa processo. A fronteira autenticada e as permissões que ela
   traz entram no 1A.2.
8. **A falha fechada não é uma permissão.** Ela é propriedade da transação: registro e operação são
   gravados juntos (FR-047). Não existe perfil que possa contorná-la, porque não existe caminho.

## Incremento 5 — Automação Governada por IA / Corte A

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `automation.plan.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.plan.create` | ✔ | ✔ | ✔ | — | — |
| `automation.plan.preview` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.plan.confirm_awareness` | ✔ | ✔ | ✔ | — | — |
| `automation.plan.approve` | ✔ | ✔ | — | — | — |
| `automation.plan.reject` | ✔ | ✔ | — | — | — |
| `automation.plan.cancel` | ✔ | ✔ | ✔ (próprio) | — | — |

## Incremento 5 — Automação Governada por IA / Corte B

Sincronizado em T925, subconjunto da fonte `specs/0043-automacao-governada-corte-b/contracts/permission-matrix.md`
v1.0. **Sem rota de execução/AWX publicada nesta subfase** — só a matriz.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `automation.catalog.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.catalog.publish` | ✔ | — | — | — | — |
| `automation.plan.execute` | ✔ | ✔ | — | — | — |
| `automation.execution.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.execution.cancel` | ✔ | ✔ | — | — | — |
| `automation.execution.rollback` | ✔ | ✔ | — | — | — |
| `automation.window.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.window.manage` | ✔ | ✔ | — | — | — |
| `automation.vendor_limit.read` | ✔ | ✔ | ✔ | — | — |
| `automation.vendor_limit.manage` | ✔ | — | — | — | — |
