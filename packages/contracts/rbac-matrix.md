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
| `user.read` — lista usuários e perfis da organização ativa, nunca o segredo (SR-012) · [ADR-0009](../../docs/adr/0009-acao-user-read-na-matriz-rbac.md) | ✔ | ✔ | — | — | — |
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

### Incremento 1A.2 — fronteira, retenção por tipo e alertas

Acrescentadas em 2026-08-28 (T115). A fonte é
`specs/001a2-endurecimento-fronteira/contracts/rbac-matrix-1a2.md`; esta cópia publicada é o contrato
vigente do produto e precisa conter **todas** as ações que o código conhece.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `preflight.run` — verifica aptidão sem ler segredo (FR-035) | ✔ | — | ✔ | — | — |
| `retention.update` — sobrescrita por tipo; **nunca encurta** (FR-017, SR-009) | ✔ | — | — | — | — |
| `alert.read` — lista alertas e estado de entrega do escopo ativo | ✔ | ✔ | ✔ | ✔ | — |
| `alert.acknowledge` — marca como reconhecido | ✔ | ✔ | ✔ | ✔ | — |
| `alert.resolve` — marca como resolvido | ✔ | ✔ | ✔ | — | — |
| `incident.read` — lista e detalha incidentes do escopo ativo | ✔ | ✔ | ✔ | ✔ | — |
| `incident.create` — abre incidente operacional | ✔ | ✔ | ✔ | ✔ | — |
| `incident.update` — atribui, comenta e altera severidade | ✔ | ✔ | ✔ | ✔ | — |
| `incident.close` — encerra com causa e ação tomadas | ✔ | ✔ | ✔ | — | — |
| `batfish.read` — lista workspaces, snapshots e validações Batfish do escopo | ✔ | ✔ | ✔ | ✔ | — |
| `batfish.snapshot.create` — registra workspace/snapshot de metadados (sem config bruta) | ✔ | ✔ | ✔ | — | — |
| `batfish.validate` — solicita caso de teste; sem motor → outcome motor_ausente | ✔ | ✔ | ✔ | — | — |
| `webhook.manage` — cria, edita e desativa destino de alerta | ✔ | — | — | — | — |
| `maintenance.read` — consulta janelas de manutenção declaradas do escopo ativo | ✔ | ✔ | ✔ | — | — |
| `maintenance.declare` — declara, altera e exclui janela; **exclui indisponibilidade da métrica** | ✔ | — | — | — | — |
| `connector.read` — lista conectores do escopo ativo, com estado e última verificação | ✔ | ✔ | ✔ | — | — |
| `connector.create` — registra conector; decide **para onde a plataforma abre conexão de saída** | ✔ | — | — | — | — |
| `connector.update` — altera endereço, credencial ou tempo limite | ✔ | — | — | — | — |
| `connector.archive` — arquiva conector; o histórico permanece | ✔ | — | — | — | — |
| `connector.check` — dispara verificação; **consome credencial e alcança a rede do cliente** | ✔ | — | ✔ | — | — |
| `destination.read` — lista e avalia allowlist de destinos do ambiente | ✔ | ✔ | ✔ | ✔ | — |
| `destination.manage` — CRUD allowlist por ambiente; decide alcance de cadastro/conexão | ✔ | — | — | — | — |
| `device.read` — lista, busca e descoberta normalizada | ✔ | ✔ | ✔ | ✔ | ✔ |
| `device.create` — cadastro manual pendente de reconciliação | ✔ | — | ✔ | ✔ | — |
| `device.update` — edita declarados e adota descoberto | ✔ | — | ✔ | ✔ | — |
| `device.archive` — arquiva; histórico preservado | ✔ | — | ✔ | — | — |
| `device.validate` — dispara validação; **consome credencial e alcança equipamento** | ✔ | — | ✔ | ✔ | — |
| `device.raw_output.read` — saída bruta redigida; mais restrita que leitura normal | ✔ | — | ✔ | — | — |
| `device.host_identity.confirm` — aceita fingerprint observado; **nunca TOFU** | ✔ | — | ✔ | ✔ | — |
| `audit.ingest` — **não é permissão de usuário**: identidade de serviço, não perfil | — | — | — | — | — |

### Incremento 3A — reconciliação Nautobot (somente-leitura)

Acrescentadas em 2026-09-01 (T503). A fonte é
`specs/003-reconciliacao-nautobot/contracts/rbac-matrix-3.md`; esta cópia publicada é o contrato
vigente do produto.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `connector.sync` — dispara sync read-only; **consome credencial e alcança Nautobot** | ✔ | — | ✔ | — | — |
| `sync.read` — histórico e status de execuções, itens e conflitos | ✔ | ✔ | ✔ | — | — |
| `device.reconcile` — reconcilia atributos estruturais (domínio) | ✔ | — | ✔ | — | — |
| `device.promote` — confirma promoção Nautobot sobre registro local | ✔ | — | ✔ | — | — |
| `reconciliation.candidate.resolve` — resolve candidato IP+site | ✔ | — | ✔ | ✔ | — |

### Incremento 4 — Copiloto IA (somente consulta)

Acrescentadas em 2026-09-02 (T604). A fonte é
`specs/004-copiloto-consulta-diagnostico/contracts/rbac-matrix-4.md`; esta cópia publicada é o contrato
vigente do produto.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `copilot.query` — envia pergunta; dispara retrievers permitidos | ✔ | ✔ | ✔ | ✔ | ✔ |
| `copilot.conversation.read` — lê histórico próprio no escopo | ✔ | ✔ | ✔ | ✔ | ✔ |
| `copilot.feedback` — thumbs / correção textual (T634); sem mutação | ✔ | ✔ | ✔ | ✔ | ✔ |

### Incremento 5 — Automação Governada por IA / Corte A

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `automation.plan.read` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.plan.create` | ✔ | ✔ | ✔ | — | — |
| `automation.plan.preview` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.plan.confirm_awareness` | ✔ | ✔ | ✔ | — | — |
| `automation.plan.approve` | ✔ | ✔ | — | — | — |
| `automation.plan.reject` | ✔ | ✔ | — | — | — |
| `automation.plan.cancel` | ✔ | ✔ | ✔ (próprio) | — | — |

### Incremento 5 — Automação Governada por IA / Corte B

Acrescentadas em 2026-09-11 (T925). A fonte é
`specs/0043-automacao-governada-corte-b/contracts/permission-matrix.md` v1.0 (sem célula `?`), aprovada
pelo PM. **Sem rota de execução/AWX publicada neste marco** — só a sincronização da matriz.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `automation.catalog.read` — lista/lê playbooks do par organização e ambiente ativo | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.catalog.publish` — publica/versiona playbook (D-5-B-05); também `POST /api/automacao/catalogo/playbooks/{id}/homologar` (D-6-07) | ✔ | — | — | — | — |
| `automation.plan.execute` — dispara execução de plano aprovado (D-5-B-01); Engenheiro não executa | ✔ | ✔ | — | — | — |
| `automation.execution.read` — lê execuções do par | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.execution.cancel` — cancela job; mesmo conjunto de permissão do disparo | ✔ | ✔ | — | — | — |
| `automation.execution.rollback` — compensação **humana** declarada no playbook (D-5-B-04); automático é disparo de sistema | ✔ | ✔ | — | — | — |
| `automation.window.read` — lê janelas de mudança do par | ✔ | ✔ | ✔ | ✔ | ✔ |
| `automation.window.manage` — cria/encerra janela | ✔ | ✔ | — | — | — |
| `automation.vendor_limit.read` — lê limite de escrita por fornecedor | ✔ | ✔ | ✔ | — | — |
| `automation.vendor_limit.manage` — altera limite; deny-by-default, só piloto (D-5-B-06) | ✔ | — | — | — | — |

### Incremento 6 — AWX Real lab

Acrescentadas em 2026-09-13. A fonte é
[`specs/0044-automacao-governada-awx-real/contracts/permission-matrix.md`](../../specs/0044-automacao-governada-awx-real/contracts/permission-matrix.md)
v0.1 (sem célula `?`), aprovada pelo PM. Permissões novas para saúde AWX, alinhamento de catálogo
e bindings de inventário lab — sem alterar células do Corte B.
`POST /api/automacao/catalogo/playbooks/{id}/homologar` reutiliza `automation.catalog.publish`
(admin_plataforma ✔; demais —) — não é ação nova; célula rota×papel na matriz 0044.
Evento de trilha correspondente: `automation.catalog.published` (past-tense; CHECK de
`audit_log` / B-035) — a permissão RBAC permanece `publish`.

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| `automation.awx.health.read` — lê saúde/alinhamento da instância AWX (sem segredo) | ✔ | ✔ | — | — | — |
| `automation.catalog.align.read` — lê resultado de drift catálogo ↔ AWX | ✔ | ✔ | ✔ | — | — |
| `automation.inventory.binding.read` — lê bindings lab (campo lab_class) | ✔ | ✔ | ✔ | — | — |
| `automation.inventory.binding.manage` — cria/desativa binding lab | ✔ | — | — | — | — |

### Ações por incremento

`preflight.run`, `audit.ingest`, `audit_trail.probe_read` e `retention.update` pertencem ao
[1A.2](../../specs/001a2-endurecimento-fronteira/spec.md). `connector.*` pertence ao
[1B](../../specs/001b-saude-conectores/spec.md). `destination.*` e `device.*` pertencem ao
[Incremento 2](../../specs/002-cadastro-validacao-dispositivos/spec.md) — matriz detalhada em
[rbac-matrix-2.md](../../specs/002-cadastro-validacao-dispositivos/contracts/rbac-matrix-2.md).
`connector.sync`, `sync.read`, `device.reconcile`, `device.promote` e
`reconciliation.candidate.resolve` pertencem ao
[Incremento 3A](../../specs/003-reconciliacao-nautobot/spec.md) — matriz detalhada em
[rbac-matrix-3.md](../../specs/003-reconciliacao-nautobot/contracts/rbac-matrix-3.md).
`copilot.query` e `copilot.conversation.read` pertencem ao
[Incremento 4](../../specs/004-copiloto-consulta-diagnostico/spec.md) — matriz detalhada em
[rbac-matrix-4.md](../../specs/004-copiloto-consulta-diagnostico/contracts/rbac-matrix-4.md).
`automation.catalog.*`, `automation.plan.execute`, `automation.execution.*`, `automation.window.*` e
`automation.vendor_limit.*` pertencem ao
[Incremento 5 / Corte B](../../specs/0043-automacao-governada-corte-b/spec.md) — matriz detalhada em
[permission-matrix.md](../../specs/0043-automacao-governada-corte-b/contracts/permission-matrix.md).
Sincronizadas em T925 **sem** rota de execução/AWX publicada nesta subfase.
`automation.awx.health.read`, `automation.catalog.align.read`, `automation.inventory.binding.*`
pertencem ao
[Incremento 6 / AWX Real lab](../../specs/0044-automacao-governada-awx-real/spec.md) — matriz
detalhada em
[permission-matrix.md](../../specs/0044-automacao-governada-awx-real/contracts/permission-matrix.md).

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
7. **Worker e Redis** entram com 1A.2 e Incremento 2. Permissões de usuário não atravessam processo;
   a fronteira usa claim assinada e identidade de serviço.
8. **A falha fechada não é uma permissão.** Ela é propriedade da transação: registro e operação são
   gravados juntos (FR-047). Não existe perfil que possa contorná-la, porque não existe caminho.
