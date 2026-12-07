/**
 * Contratos versionados do Incremento 1A.1.
 *
 * A matriz de permissão é a FONTE ÚNICA de FR-010: o motor de RBAC deriva
 * daqui, e o teste percorre esta tabela inteira exigindo negativa em cada
 * célula negada. Alterar permissão sem alterar `rbac-matrix.md` é o tipo de
 * divergência que o teste existe para pegar.
 */
export const ROLES = [
  "admin_plataforma",
  "gestor",
  "engenheiro",
  "analista_noc",
  "leitor",
] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  "org.update",
  "user.read",
  "user.create",
  "user.deactivate",
  "membership.assign",
  "membership.revoke",
  "session.switch_scope",
  "environment.read",
  "environment.create",
  "environment.update",
  "environment.archive",
  "unit.read",
  "unit.create",
  "unit.update",
  "unit.archive",
  "credential.read",
  "credential.create",
  "credential.rotate",
  "credential.revoke",
  "retention.read",
  "health.read",
  "audit.read",
  "audit.export",

  // Incremento 1A.2 (T115). Derivadas de
  // specs/001a2-endurecimento-fronteira/contracts/rbac-matrix-1a2.md, que é a
  // fonte — o código copia a matriz, nunca o contrário.
  "preflight.run",
  "retention.update",
  "alert.read",
  "alert.acknowledge",
  "alert.resolve",
  "incident.read",
  "incident.create",
  "incident.update",
  "incident.close",
  "webhook.manage",
  "audit.ingest",

  // B-014 (T198). Separadas de propósito: declarar janela APAGA
  // indisponibilidade da métrica, e ler a janela é o que torna a métrica
  // explicável. Ver a explicação não é poder escrevê-la.
  "maintenance.read",
  "maintenance.declare",

  // Incremento 1B (T305/T306). Derivadas da matriz publicada, que é a fonte.
  "connector.read",
  "connector.create",
  "connector.update",
  "connector.archive",
  "connector.check",

  // Incremento 2 (T408). Derivadas de rbac-matrix-2.md.
  "destination.read",
  "destination.manage",
  "device.read",
  "device.create",
  "device.update",
  "device.archive",
  "device.validate",
  "device.raw_output.read",
  "device.host_identity.confirm",

  // Incremento 3A (T504). Derivadas de rbac-matrix-3.md.
  "connector.sync",
  "sync.read",
  "device.reconcile",
  "device.promote",
  "reconciliation.candidate.resolve",

  // Incremento 4 (T605). Copiloto somente consulta — ADR-0023.
  "copilot.query",
  "copilot.conversation.read",
  // T634 · feedback thumbs + correção (sem mutação de rede).
  "copilot.feedback",

  // Incremento 5 / Corte A — automação governada, sem execução.
  "automation.plan.read",
  "automation.plan.create",
  "automation.plan.preview",
  "automation.plan.confirm_awareness",
  "automation.plan.approve",
  "automation.plan.reject",
  "automation.plan.cancel",

  // Incremento 5 / Corte B (T925). Derivadas de
  // specs/0043-automacao-governada-corte-b/contracts/permission-matrix.md v1.0
  // (sem célula `?`), que é a fonte. NÃO inclui rota de execução/AWX — só a
  // matriz. `automation.plan.execute` dispara a execução; as demais cobrem
  // catálogo, execução, janela e limite de escrita por fornecedor.
  "automation.catalog.read",
  "automation.catalog.publish",
  "automation.plan.execute",
  "automation.execution.read",
  "automation.execution.cancel",
  "automation.execution.rollback",
  "automation.window.read",
  "automation.window.manage",
  "automation.vendor_limit.read",
  "automation.vendor_limit.manage",
  "automation.awx.health.read",
  "automation.catalog.align.read",
  "automation.inventory.binding.read",
  "automation.inventory.binding.manage",

  // 0061 — Batfish offline (sem motor live).
  "batfish.read",
  "batfish.snapshot.create",
  "batfish.validate",
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * Ações que NÃO EXISTEM — não são negadas, simplesmente não têm rota nem
 * caminho de código. O teste de contrato confirma a ausência (T058).
 */
export const NONEXISTENT_ACTIONS = [
  "credential.reveal", // SR-007, SR-008
  "audit.update",
  "audit.delete", // FR-014, SR-004
  "audit.discard", // FR-016 — processo administrativo, fora da aplicação
] as const;

const A = (...roles: Role[]) => new Set<Role>(roles);
const ALL = A("admin_plataforma", "gestor", "engenheiro", "analista_noc", "leitor");

/** Negado por padrão (FR-009): ação ausente deste mapa é negada para todos. */
export const MATRIX: Readonly<Record<Action, ReadonlySet<Role>>> = {
  "org.update": A("admin_plataforma"),
  "user.read": A("admin_plataforma", "gestor"),
  "user.create": A("admin_plataforma"),
  "user.deactivate": A("admin_plataforma"),
  "membership.assign": A("admin_plataforma"),
  "membership.revoke": A("admin_plataforma"),
  "session.switch_scope": ALL,
  "environment.read": ALL,
  "environment.create": A("admin_plataforma"),
  "environment.update": A("admin_plataforma"),
  "environment.archive": A("admin_plataforma"),
  "unit.read": ALL,
  "unit.create": A("admin_plataforma"),
  "unit.update": A("admin_plataforma"),
  "unit.archive": A("admin_plataforma"),
  "credential.read": ALL, // apelido, tipo, responsável, versão — nunca o valor
  "credential.create": A("admin_plataforma", "engenheiro"),
  "credential.rotate": A("admin_plataforma", "engenheiro"),
  "credential.revoke": A("admin_plataforma", "engenheiro"),
  "retention.read": A("admin_plataforma", "gestor", "engenheiro"),
  "health.read": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "audit.read": A("admin_plataforma", "gestor", "engenheiro"),
  "audit.export": A("admin_plataforma", "gestor"),

  // --- Incremento 1A.2 ---

  "preflight.run": A("admin_plataforma", "engenheiro"),
  "retention.update": A("admin_plataforma"),
  "alert.read": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "alert.acknowledge": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  // Mais estreita que acknowledge: resolver encerra o alerta, reconhecer só
  // diz que alguém viu.
  "alert.resolve": A("admin_plataforma", "gestor", "engenheiro"),
  "incident.read": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "incident.create": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "incident.update": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "incident.close": A("admin_plataforma", "gestor", "engenheiro"),
  // Leitura acompanha `retention.read` e `health.read`: quem lê a
  // disponibilidade precisa ver o que a explica, senão vê 99,9% sem poder
  // descobrir por quê. O Analista NOC fica de fora — janela de manutenção é
  // decisão de planejamento, e o painel de operação não melhora com ela.
  "maintenance.read": A("admin_plataforma", "gestor", "engenheiro"),
  // Escrita com o admin sozinho, como `retention.update` e `webhook.manage`:
  // declarar janela é poder sobre o número que mede a própria plataforma.
  "maintenance.declare": A("admin_plataforma"),
  // --- Incremento 1B ---

  "connector.read": A("admin_plataforma", "gestor", "engenheiro"),
  // Registrar conector decide PARA ONDE a plataforma abre conexão de saída, e
  // com que credencial. Mesmo raciocínio de `webhook.manage`: quem administra a
  // organização não ganha, por isso, o poder de apontar a plataforma para um
  // host de sua escolha.
  "connector.create": A("admin_plataforma"),
  "connector.update": A("admin_plataforma"),
  "connector.archive": A("admin_plataforma"),
  // SEPARADA de `connector.read`, e não herdada dela: disparar a verificação
  // CONSOME a credencial e alcança a rede do cliente. É ação, não leitura — e o
  // Engenheiro a tem porque é quem diagnostica; o Gestor, que acompanha, não.
  "connector.check": A("admin_plataforma", "engenheiro"),
  "destination.read": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "destination.manage": A("admin_plataforma"),
  "device.read": ALL,
  "device.create": A("admin_plataforma", "engenheiro", "analista_noc"),
  "device.update": A("admin_plataforma", "engenheiro", "analista_noc"),
  "device.archive": A("admin_plataforma", "engenheiro"),
  "device.validate": A("admin_plataforma", "engenheiro", "analista_noc"),
  "device.raw_output.read": A("admin_plataforma", "engenheiro"),
  // SEPARADA de validate/update: aceitar fingerprint observado é decisão de
  // confiança (nunca TOFU). Quem valida vê a pendência; quem confirma assume
  // a identidade. Mesmos perfis operacionais de validate.
  "device.host_identity.confirm": A("admin_plataforma", "engenheiro", "analista_noc"),
  // --- Incremento 3A ---

  // SEPARADA de connector.read e connector.check: sync consome credencial e
  // alcança Nautobot — ação de inventário, não diagnóstico pontual.
  "connector.sync": A("admin_plataforma", "engenheiro"),
  // Leitura de execuções e candidatos — gestor acompanha sem disparar.
  "sync.read": A("admin_plataforma", "gestor", "engenheiro"),
  // Domínio de reconciliação estrutural — promoção e vínculo canônico.
  "device.reconcile": A("admin_plataforma", "engenheiro"),
  // Confirmação explícita de promoção Nautobot sobre local.
  "device.promote": A("admin_plataforma", "engenheiro"),
  // Candidato IP+site: decisão operacional — Analista NOC incluído.
  "reconciliation.candidate.resolve": A("admin_plataforma", "engenheiro", "analista_noc"),

  // Incremento 4 (T605). Copiloto somente consulta — ADR-0023.
  "copilot.query": ALL,
  "copilot.conversation.read": ALL,
  "copilot.feedback": ALL,

  "automation.plan.read": ALL,
  "automation.plan.create": A("admin_plataforma", "gestor", "engenheiro"),
  "automation.plan.preview": ALL,
  "automation.plan.confirm_awareness": A("admin_plataforma", "gestor", "engenheiro"),
  "automation.plan.approve": A("admin_plataforma", "gestor"),
  "automation.plan.reject": A("admin_plataforma", "gestor"),
  "automation.plan.cancel": A("admin_plataforma", "gestor", "engenheiro"),

  // --- Incremento 5 / Corte B (T925) ---
  //
  // Sem rota de execução/AWX neste marco: só a matriz. `catalog.read`,
  // `execution.read`, `window.read` e `vendor_limit.read` não têm efeito e por
  // isso não entram em ALLOWED_FIELDS (mesma regra de `automation.plan.read`).
  "automation.catalog.read": ALL,
  // Publicar/versionar catálogo decide QUAL playbook a plataforma pode
  // disparar contra equipamento — mesmo raciocínio de `connector.create`:
  // amplo demais para o Gestor, que acompanha sem decidir o que entra no
  // catálogo.
  "automation.catalog.publish": A("admin_plataforma"),
  // Disparo real de execução AWX sobre plano já aprovado. Engenheiro NÃO
  // executa (D-5-B-01 A): quem cria/aprova o plano não é, por isso, quem tem
  // o botão de disparar contra o equipamento.
  "automation.plan.execute": A("admin_plataforma", "gestor"),
  "automation.execution.read": ALL,
  // Mesmo conjunto de `automation.plan.execute`: quem pode disparar pode
  // cancelar o próprio disparo.
  "automation.execution.cancel": A("admin_plataforma", "gestor"),
  // Compensação HUMANA declarada no playbook (D-5-B-04 C); o rollback
  // automático pós-falha de pós-checagem é disparo de sistema, sem célula de
  // usuário.
  "automation.execution.rollback": A("admin_plataforma", "gestor"),
  "automation.window.read": ALL,
  "automation.window.manage": A("admin_plataforma", "gestor"),
  // Leitura de limite por fornecedor inclui o Engenheiro, que diagnostica
  // bloqueio de execução — mesmo padrão de `retention.read`.
  "automation.vendor_limit.read": A("admin_plataforma", "gestor", "engenheiro"),
  // Alterar limite decide COMANDO POR FORNECEDOR permitido contra
  // equipamento real — poder estreito de propósito, e só o piloto
  // (D-5-B-06) o exerce.
  "automation.vendor_limit.manage": A("admin_plataforma"),
  "automation.awx.health.read": A("admin_plataforma", "gestor"),
  "automation.catalog.align.read": A("admin_plataforma", "gestor", "engenheiro"),
  "automation.inventory.binding.read": A("admin_plataforma", "gestor", "engenheiro"),
  "automation.inventory.binding.manage": A("admin_plataforma"),

  // PRÓPRIA, e não `org.update`. São riscos diferentes: `org.update` muda
  // retenção e fuso; `webhook.manage` aponta para ONDE a plataforma inicia
  // conexão de saída. Quem precisa corrigir o fuso não deveria, por isso,
  // ganhar a capacidade de redirecionar alertas para um host de sua escolha —
  // isso é exfiltração com outro nome. Separadas, ainda que hoje só o
  // admin_plataforma tenha as duas.
  "webhook.manage": A("admin_plataforma"),
  // NEGADA PARA TODOS OS PERFIS, de propósito. A ingestão não é acessada por
  // usuário: é a fronteira entre dois processos, autorizada por IDENTIDADE DE
  // SERVIÇO (service_identity.authorized_actions), verificada pela aplicação
  // contra o certificado apresentado (ADR-0010). Está aqui, e não ausente,
  // para que o teste confirme que nenhum caminho de usuário a alcança —
  // ausência não é verificável, negativa explícita é.
  "audit.ingest": A(),

  // --- 0061 Batfish offline ---
  "batfish.read": A("admin_plataforma", "gestor", "engenheiro", "analista_noc"),
  "batfish.snapshot.create": A("admin_plataforma", "gestor", "engenheiro"),
  "batfish.validate": A("admin_plataforma", "gestor", "engenheiro"),
};
