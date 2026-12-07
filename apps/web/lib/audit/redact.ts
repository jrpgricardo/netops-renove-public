/**
 * T016 · Redação por LISTA DE PERMISSÃO (FR-013, SR-002).
 *
 * Cada ação auditável declara os campos que podem ser gravados. Todo o resto é
 * descartado, sem exceção.
 *
 * A escolha é deliberada e é o oposto de uma lista de negação: com denylist,
 * um campo com nome inesperado vaza até alguém notar. Aqui, esquecer de
 * declarar um campo faz ele sumir da trilha — omite, nunca vaza. Falha fechada
 * também na redação.
 */
export const ALLOWED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  // Cobre também a alteração de FUSO HORÁRIO do 1A.2 (ADR-0012): `field`
  // recebe 'timezone', e `from`/`to` os identificadores IANA. Não precisa de
  // entrada própria — a forma campo/de/para já descreve qualquer alteração de
  // atributo da organização, e criar uma ação separada por atributo faria a
  // lista crescer sem acrescentar garantia.
  // `scope_kind` entrou em T163: com retenção por tipo, um evento que diz
  // "de 365 para 7" sem dizer de QUE tipo é um evento que não se pode
  // investigar — dois ajustes no mesmo dia viram um borrão na consulta.
  "org.update": ["org_id", "field", "from", "to", "scope_kind"],
  "auth.login": ["login_attempted"],
  "auth.logout": [],
  "session.switch_scope": ["from_org", "from_env", "to_org", "to_env"],
  "user.create": ["login", "user_id"],
  "user.deactivate": ["user_id", "sessions_revoked"],
  "membership.assign": ["user_id", "role", "environment_id", "unit_restriction"],
  "membership.revoke": ["user_id", "environment_id"],
  "environment.create": ["environment_id", "slug", "kind"],
  "environment.update": ["environment_id", "field", "from", "to"],
  "unit.update": ["unit_id", "field", "from", "to"],
  "environment.archive": ["environment_id"],
  "unit.create": ["unit_id", "name"],
  "unit.archive": ["unit_id"],
  "credential.create": ["credential_id", "alias", "auth_method", "owner_user_id"],
  "credential.rotate": ["credential_id", "from_version", "to_version"],
  // `vault_path` é CAMINHO, não valor: diz onde o segredo esteve, e é o que
  // permite conferir a destruição contra a trilha do próprio cofre (FR-051).
  "credential.revoke": ["credential_id", "vault_versions_destroyed", "vault_path"],
  "audit.export": ["period_from", "period_to", "row_count"],
  "audit.retention_discard": ["period_from", "period_to", "row_count", "policy_days", "reason"],

  // Expurgo por TIPO (T162, FR-018). `executor` entra porque a rotina roda fora
  // da aplicação, sob papel de plataforma: sem ele, o evento diria o que saiu e
  // não diria quem mandou. `scope_kind` distingue o expurgo de sessão do de
  // alerta — sem ele, dois expurgos no mesmo dia viram um borrão na consulta.
  "retention.purge": [
    "scope_kind", "policy_days", "row_count", "period_from", "period_to", "reason", "executor",
  ],
  "authz.denied": ["action_attempted", "reason"],

  // --- Incremento 1A.2 (T117) ---
  //
  // Ações de RBAC (as seis primeiras) foram declaradas junto de T115, porque o
  // gate de ausências exige que toda ação com efeito declare campos antes de
  // existir. As do worker vêm aqui, e não são ações de RBAC: seguem o padrão de
  // `auth.login` e `authz.denied`, que são auditáveis sem serem permissões.

  // Nenhum identificador de credencial nem caminho de cofre: o preflight
  // responde SE poderia agir, e o que interessa à trilha é o desfecho, não o
  // alvo. `outcome` é categoria fechada (FR-035), nunca mensagem crua.
  "preflight.run": ["credential_id", "outcome", "duration_ms"],

  // `from_days`/`to_days` mostram que a retenção não encurtou (FR-017, SR-009);
  // sem os dois, a trilha não provaria a invariante que a rota impõe.
  "retention.update": ["scope_kind", "from_days", "to_days"],

  // `state_from`/`state_to` entraram em T159: a transição é o fato auditado, e
  // um evento que diz "reconheceu" sem dizer de onde veio não distingue o
  // primeiro reconhecimento de um reconhecimento repetido.
  "alert.acknowledge": ["alert_id", "alert_kind", "state_from", "state_to"],
  "incident.create": ["incident_id", "severity", "device_id", "ticket_ref"],
  "incident.update": [
    "incident_id", "severity", "state", "assignee_user_id", "ticket_ref",
    "evidence_kind", "evidence_count",
  ],
  "incident.close": ["incident_id", "severity", "state"],
  "ops_event.create": ["event_id", "kind", "device_id", "incident_id", "severity"],
  "batfish.snapshot.create": [
    "workspace_id", "snapshot_id", "label", "site", "device_count",
  ],
  "batfish.validate": [
    "workspace_id", "snapshot_id", "case_kind", "validation_outcome",
    "has_src", "has_dst", "has_interface", "plan_id",
  ],
  "copilot.feedback": [
    "conversation_id", "message_id", "rating", "has_note",
  ],
  "alert.resolve": ["alert_id", "alert_kind", "resolution", "state_from", "state_to"],

  // `endpoint_url` é o destino, e é justamente o que precisa ficar registrado:
  // redirecionar alerta para um host próprio é exfiltração com outro nome, e a
  // trilha tem de mostrar para onde a plataforma passou a falar. `secret_ref` é
  // CAMINHO no cofre, nunca valor (SR-008).
  // `host` entrou em T172 e é o que a rota grava: o caminho da URL pode carregar
  // token de rota do receptor, e a trilha não é lugar para o segredo de
  // ninguém — nem o de terceiro. `endpoint_url` permanece declarado porque a
  // gestão pode querer registrar o destino inteiro num caso futuro; enquanto
  // ninguém o envia, ele não aparece — a lista permite, não obriga.
  "webhook.manage": ["endpoint_id", "endpoint_url", "operation", "secret_ref", "host"],

  // Janela de manutenção (T205, B-014). Declarar uma janela EXCLUI
  // indisponibilidade da métrica; excluí-la devolve o período ao cálculo. As
  // duas direções mexem no número que mede a plataforma, então as duas entram
  // na trilha com o intervalo e o motivo — sem eles, o registro diria que
  // alguém mexeu e não diria em quê.
  // Conectores (1B). `host` e `kind` — NUNCA o endereço completo: o caminho pode
  // carregar token de rota do serviço do cliente, e a trilha não é lugar para o
  // segredo de terceiro. Nunca corpo, nunca cabeçalho, nunca a credencial.
  "connector.create": ["connector_id", "kind", "host", "credential_id"],
  "connector.update": ["connector_id", "kind", "host", "field", "credential_id"],
  "connector.archive": ["connector_id", "kind", "host"],
  // A verificação registra o DESFECHO e o erro já sanitizado na origem — o
  // worker o produz sem corpo bruto, sem cabeçalho e sem caminho interno.
  "connector.check": ["connector_id", "kind", "host", "state", "duration_ms", "sanitized_error"],
  // A EXCEÇÃO da ADR-0016, auditada em toda invocação. Descreve QUEM pediu,
  // de QUAL conector e QUANDO — e nada mais. Um campo de valor aqui seria
  // exatamente o vazamento que a exceção existe para não produzir.
  "connector.secret_access": ["connector_id", "credential_id", "purpose"],

  // Incremento 2 — dispositivos e allowlist tenant.
  "destination.create": ["kind", "value", "entries_before"],
  "destination.delete": ["kind", "value"],
  "device.create": ["device_id", "host", "vendor_id", "platform_id", "credential_id"],
  "device.update": ["device_id", "host"],
  "device.oxidized_node": ["device_id", "connector_id", "node_name", "node_group"],
  "device.napalm_facts": ["device_id", "outcome", "driver", "sanitized_error"],
  "device.napalm_interfaces": ["device_id", "outcome", "driver", "sanitized_error", "source"],
  "device.napalm_routes": ["device_id", "outcome", "driver", "sanitized_error", "source"],
  "device.napalm_neighbors": ["device_id", "outcome", "driver", "sanitized_error", "source"],
  "device.lab_write_binding": [
    "phase", "device_id", "host", "credential_alias", "credential_id",
    "previous_credential_id", "correlation_id",
  ],
  "device.f2_cml_iosxe_write_bind": [
    "device_id", "from_alias", "to_alias", "correlation_id",
  ],
  "device.f2_cml_iosxe_write_restore": [
    "device_id", "restored_alias", "correlation_id",
  ],
  "device.f2_fortios_write_bind": [
    "device_id", "from_alias", "to_alias", "correlation_id",
  ],
  "device.f2_fortios_write_restore": [
    "device_id", "restored_alias", "correlation_id",
  ],
  "device.archive": ["device_id", "host"],
  "device.validate": [
    "device_id", "verdict", "duration_ms", "sanitized_error", "credential_version",
  ],
  "device.secret_access": ["device_id", "credential_id", "purpose"],
  "device.host_identity.confirm": ["device_id", "fingerprint_kind", "reason"],
  "device.adopt": ["device_id", "field", "from", "to", "reason"],

  // Incremento 3A — reconciliação Nautobot (somente leitura).
  "connector.sync": ["connector_id", "sync_run_id"],
  "connector.sync.start": ["connector_id", "sync_run_id"],
  "connector.sync.finish": [
    "connector_id", "sync_run_id", "imported_count", "linked_count",
    "conflict_count", "candidate_count", "error_summary",
    "interfaces_count", "ip_addresses_count", "racks_count", "platforms_count",
  ],
  "device.import": ["device_id", "nautobot_external_id", "sync_run_id"],
  "sync.conflict.detected": [
    "sync_run_id", "device_id", "field_name", "nautobot_external_id",
  ],
  "device.reconcile": ["device_id", "match_kind", "nautobot_external_id"],
  "device.promote": ["device_id", "nautobot_external_id"],
  "reconciliation.candidate.resolve": ["candidate_id", "decision", "device_id"],

  // Incremento 4 — Copiloto (ADR-0026). Sem prompt/resposta integral.
  "copilot.query": [
    "conversation_id", "correlation_id", "domains_granted", "outcome", "latency_ms",
  ],
  "copilot.retention.purge": [
    "row_count", "period_from", "period_to", "policy_days", "reason", "executor",
  ],

  // Incremento 5 / Corte A — o preview é hash, nunca payload bruto.
  // Permissões RBAC (absences.spec) e eventos past-tense (SR-083) convivem:
  // a matriz usa `create`/`approve`; a trilha grava `created`/`approved`.
  "automation.plan.create": ["plan_id", "device_id", "status", "preview_hash", "sod_policy"],
  "automation.plan.confirm_awareness": ["plan_id", "warning_count"],
  "automation.plan.approve": ["plan_id", "approved_by", "preview_hash", "justificativa", "sod_policy"],
  "automation.plan.reject": ["plan_id", "justificativa"],
  "automation.plan.cancel": ["plan_id", "reason"],
  "automation.plan.created": ["plan_id", "device_id", "status", "preview_hash", "sod_policy"],
  "automation.plan.submitted": ["plan_id", "status", "expires_at", "preview_hash"],
  "automation.plan.awareness_confirmed": ["plan_id", "warning_count"],
  // `reason` = código canônico (ex. bridge_vlan_ambigua / routeros_vlan_id_invalido).
  "automation.plan.conflict_detected": ["plan_id", "severity", "conflict_count", "reason"],
  "automation.plan.requires_review": ["plan_id", "error_count"],
  "automation.plan.approved": ["plan_id", "approved_by", "preview_hash", "justificativa", "sod_policy"],
  "automation.plan.rejected": ["plan_id", "justificativa"],
  "automation.plan.expired": ["plan_id", "expires_at"],
  "automation.plan.cancelled": ["plan_id", "reason"],
  "automation.plan.auto_approve_denied": ["plan_id", "reason", "sod_policy"],

  // Incremento 5 / Corte B (T925). Metadados de execução, NUNCA segredo:
  // `awx_job_id` é identificador de job, não credencial; nenhum extra_vars ou
  // saída de playbook entra aqui. Espelha o estilo de `automation.plan.*` —
  // ações RBAC (presente) convivem com eventos past-tense da trilha.
  //
  // RBAC `automation.catalog.publish` (authorize na rota homologar) ≠ evento
  // de trilha. O CHECK de `audit_log` admite past-tense `published` /
  // `aligned` / `drift` / `motor_unavailable` (B-035, 0060). A allowlist de
  // `publish` permanece para o par RBAC↔redact (como `automation.plan.create`),
  // mas `homologarPlaybook` grava apenas `published`.
  "automation.catalog.publish": [
    "playbook_id", "slug", "version", "risk", "rollback_declared",
    "content_hash", "idempotente",
  ],
  "automation.plan.execute": [
    "plan_id", "execution_id", "playbook_id", "window_id", "status", "awx_job_id", "correlation_id",
  ],
  "automation.execution.cancel": [
    "execution_id", "plan_id", "status", "awx_job_id", "reason", "correlation_id",
  ],
  "automation.execution.rollback": [
    "execution_id", "plan_id", "compensates_execution_id", "status", "awx_job_id", "reason",
    "correlation_id",
  ],
  "automation.window.manage": [
    "window_id", "operation", "starts_at", "ends_at", "reason",
  ],
  "automation.vendor_limit.manage": [
    "vendor", "command_class", "allowed", "reason",
  ],
  // Eventos past-tense da trilha (migração 0039) — convivem com ações RBAC.
  // `content_hash` / `idempotente`: metadados públicos (ADR-0034), não segredo.
  "automation.catalog.published": [
    "playbook_id", "slug", "version", "risk", "rollback_declared", "command_class",
    "content_hash", "idempotente",
  ],
  "automation.execution.denied": [
    "plan_id", "execution_id", "reason", "correlation_id", "sod_policy",
  ],
  // W6 · secret-bridge de launch (D-5-B-10 A): metadados só — nunca o valor.
  "automation.secret_access": [
    "credential_id", "purpose", "correlation_id",
  ],
  "automation.execution.started": [
    "plan_id", "execution_id", "playbook_id", "window_id", "status", "awx_job_id", "correlation_id",
  ],
  "automation.execution.callback": [
    "execution_id", "status", "awx_job_id", "correlation_id",
  ],
  "automation.execution.cancelled": [
    "execution_id", "plan_id", "status", "awx_job_id", "reason", "correlation_id",
  ],
  "automation.execution.completed": [
    "execution_id", "plan_id", "status", "awx_job_id", "reason", "correlation_id",
  ],
  "automation.execution.partial": [
    "execution_id", "plan_id", "status", "awx_job_id", "correlation_id",
  ],
  "automation.rollback.started": [
    "execution_id", "plan_id", "compensates_execution_id", "status", "awx_job_id", "correlation_id",
  ],
  "automation.rollback.completed": [
    "execution_id", "plan_id", "compensates_execution_id", "status", "awx_job_id", "reason", "correlation_id",
  ],
  "automation.window.created": [
    "window_id", "starts_at", "ends_at", "reason",
  ],
  "automation.sc134_write_session.created": [
    "session_id", "starts_at", "ends_at", "device_id", "backup_ref", "correlation_id",
  ],
  "automation.sc134_write_session.revoked": [
    "session_id", "correlation_id",
  ],
  "automation.sc134_write_session.expired": [
    "session_id", "correlation_id",
  ],
  "automation.f2_cml_iosxe_write_session.created": [
    "session_id", "starts_at", "ends_at", "device_id", "backup_ref", "correlation_id",
  ],
  "automation.f2_cml_iosxe_write_session.revoked": [
    "session_id", "correlation_id",
  ],
  "automation.f2_cml_iosxe_write_session.expired": [
    "session_id", "correlation_id",
  ],
  "automation.f2_cml_write_binding.transition": [
    "session_id", "device_id", "purpose", "from_state", "to_state",
    "correlation_id", "reason",
  ],
  "automation.f2_fortios_write_session.created": [
    "session_id", "starts_at", "ends_at", "device_id", "backup_ref", "correlation_id",
    // H-F2-M2: snapshot factual sanitizado (escalares / string[]; sem segredo).
    "preflight_verdict", "preflight_go_real_session", "preflight_checks",
    "preflight_external_intact",
  ],
  "automation.f2_fortios_write_session.revoked": [
    "session_id", "correlation_id",
  ],
  "automation.f2_fortios_write_session.expired": [
    "session_id", "correlation_id",
  ],
  "automation.vendor_limit.updated": [
    "vendor", "command_class", "allowed", "reason",
  ],
  "maintenance.declare": [
    "window_id", "operation", "starts_at", "ends_at", "declared_at", "reason",
  ],

  // --- Incremento 6 / AWX Real (laboratório) — T1021-T1035 ---
  //
  // Nenhum destes campos carrega token, senha, URL com credencial ou hash de
  // conteúdo bruto de configuração: `content_hash` é o SHA-256 do playbook
  // Ansible homologado (metadado, não segredo), e `version_pin`/`label` são
  // identificadores operacionais, nunca hostname/IP (SR-114, FR-122).
  "automation.awx.health": ["status", "version_pin", "label", "result"],
  // Snapshot do gate de drift catálogo × motor (T1032, FR-115, D-6-04/07):
  // `instance_id` referencia o motor checado; `template_found`/`hash_matches`/
  // `inventory_lab_only` são os três componentes do `result`.
  "automation.catalog.aligned": [
    "playbook_id", "instance_id", "result", "template_found", "hash_matches",
    "inventory_lab_only", "content_hash", "correlation_id",
  ],
  "automation.catalog.drift": [
    "playbook_id", "instance_id", "result", "template_found", "hash_matches",
    "inventory_lab_only", "content_hash", "correlation_id",
  ],
  "automation.catalog.motor_unavailable": [
    "playbook_id", "instance_id", "result", "template_found", "hash_matches",
    "inventory_lab_only", "content_hash", "correlation_id",
  ],
  // Recusa isolada por alvo fora do laboratório ou drift de catálogo
  // (`alvo_nao_laboratorio`, `awx_drift`, `motor_indisponivel`,
  // `fora_do_piloto`) — ação própria para a investigação não misturar esta
  // causa com a recusa genérica do Corte B (`automation.execution.denied`).
  "automation.execution.denied_lab": [
    "plan_id", "execution_id", "device_id", "reason", "correlation_id",
  ],
  // Ação RBAC (PUT) + evento past-tense da trilha (mesmo shape; T1031).
  "automation.inventory.binding.manage": [
    "device_id", "lab_class", "inventory_name", "active",
  ],
  "automation.inventory.binding_updated": [
    "device_id", "lab_class", "inventory_name", "active",
  ],

  // Evento originado no worker. `service_identity` é a identidade VERIFICADA
  // pela aplicação, não a alegada; `scope_source` registra se o escopo veio da
  // verificação, foi divergente ou não era verificável (FR-020, SR-005).
  "audit.ingest": ["service_identity", "event_id", "scope_source", "batch_size"],

  // Conflito de integridade na ingestão (T185, ADR-0013). Os DOIS hashes, para
  // que a investigação seja possível — e NUNCA o conteúdo divergente, que é dado
  // de origem possivelmente comprometida. Ecoá-lo para dentro da trilha deixaria
  // o atacante escrever nela pelo caminho do incidente que ele mesmo provocou.
  "audit.integrity_conflict": ["service_identity", "event_id", "received_hash", "stored_hash"],

  // Alerta drenado para a trilha (T165, FR-043). `gap_*` é o coração do evento:
  // sem a lacuna explícita, o registro pareceria apenas atrasado, e quem
  // investiga confiaria numa continuidade que não houve.
  "alert.raised": ["component", "severity", "runbook_ref", "gap_from", "gap_to", "gap_seconds"],



  // Divergência entre escopo alegado e verificado (T147, FR-020, SR-005).
  "audit.scope_mismatch": ["service_identity", "claimed_org_id", "claimed_environment_id", "event_id"],

  // --- Eventos originados no WORKER (T117) ---
  //
  // Não são permissões: nenhum perfil as recebe, e nenhuma rota de usuário as
  // dispara. São fatos que a fronteira registra sobre si mesma, e chegam à
  // trilha pela ingestão verificada (FR-019, ADR-0010).
  //
  // A regra que vale para as três: NADA que venha do lado não confiável entra
  // sem passar por aqui. O worker pode ser o processo comprometido, e o que ele
  // alega sobre si mesmo é dado de origem duvidosa — por isso `service_identity`
  // é sempre a identidade VERIFICADA pela aplicação, nunca a apresentada.

  // Recusa de identidade na fronteira. `subject_dn` é o DN do certificado
  // apresentado — dado público, e é justamente o que quem investiga precisa para
  // saber QUEM tentou. `reason` é categoria fechada, nunca a mensagem crua da
  // biblioteca de TLS: ela pode ecoar conteúdo do certificado apresentado.
  "worker.identity_rejected": ["subject_dn", "fingerprint_sha256", "reason"],

  // Divergência entre o escopo ALEGADO no corpo e o VERIFICADO na claim
  // (FR-020, SR-005). Os dois são gravados de propósito: sem o alegado, não se
  // sabe o que a origem tentou afirmar; sem o verificado, não se sabe o que
  // prevaleceu. O evento vai para escopo de sistema, e o par alegado fica como
  // parâmetro — nunca como escopo da linha.
  "worker.scope_mismatch": ["service_identity", "claimed_org_id", "claimed_environment_id", "verified_scope"],

  // Fila local no limite (ADR-0010): 10.000 eventos ou 100 MB, falha fechada ao
  // atingir, alerta preventivo aos 80%. Nenhum conteúdo de evento retido entra
  // aqui — só a contagem e a ocupação, que é o que decide a ação do operador.
  "worker.queue_saturated": ["service_identity", "queued_events", "queue_bytes", "capacity_pct"],
};

export class UndeclaredActionError extends Error {
  constructor(action: string) {
    super(
      `ação '${action}' não declara campos permitidos em ALLOWED_FIELDS (FR-013). ` +
        `Declare-a antes de auditá-la — a lista de permissão falha fechada.`,
    );
    this.name = "UndeclaredActionError";
  }
}

/**
 * Valores auditáveis são deliberadamente restritos a escalares e listas de
 * escalares. Um objeto aninhado na trilha é o caminho mais fácil para um
 * segredo entrar sem ninguém declarar campo nenhum.
 */
export type AuditValue = string | number | boolean | null | readonly (string | number)[];

export function redact(
  action: string,
  params: Record<string, unknown>,
): Record<string, AuditValue> {
  const allowed = ALLOWED_FIELDS[action];
  if (!allowed) throw new UndeclaredActionError(action);

  const out: Record<string, AuditValue> = {};
  for (const field of allowed) {
    if (!(field in params)) continue;
    const v = params[field];
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) {
      out[field] = v as AuditValue;
    } else if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) {
      out[field] = v;
    }
    // Qualquer outra forma é descartada em silêncio: a lista de permissão
    // omite, nunca vaza.
  }
  return out;
}
