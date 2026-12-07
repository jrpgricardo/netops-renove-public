/**
 * Mensagens sanitizadas para pré-check / execução de automação (RouterOS VLAN lab).
 * Descrevem a regra — nunca valores de credencial, host ou resposta REST bruta.
 */

const ROUTEROS_VLAN_PRECHECK: Record<string, string> = {
  parametro_invalido_lab_routeros_vlan:
    "Parâmetros bridge-vlan inválidos — revise bridge, interfaces, nome e estado no plano.",
  routeros_vlan_id_invalido:
    "O vlan_id deve estar na faixa de laboratório (3000–3010).",
  routeros_bridge_ausente:
    "A bridge informada não foi encontrada no equipamento (pré-checagem ao vivo).",
  routeros_interface_ausente:
    "Interface tagged ou untagged ausente no equipamento (pré-checagem ao vivo).",
  interface_fora_da_bridge:
    "Uma interface informada não pertence à bridge esperada (pré-checagem ao vivo).",
  routeros_vlan_conflito:
    "Conflito de VLAN no equipamento — o estado não é idempotente com o plano.",
  nome_colisao:
    "Nome de VLAN em colisão com objeto existente no equipamento.",
  bridge_vlan_ambigua:
    "Configuração bridge/VLAN ambígua no equipamento — revise parâmetros do plano.",
  routeros_acesso_admin_falhou:
    "Acesso HTTPS REST de leitura ao equipamento falhou — credencial, permissão ou conectividade.",
  routeros_host_identity_divergente:
    "Identidade TLS do host não confere com o fingerprint confirmado no cadastro.",
  pos_checagem_divergente_routeros_vlan:
    "Pós-checagem: o estado bridge/VLAN no equipamento não corresponde ao esperado após a ida.",
  lab_baseline_ausente:
    "Baseline lab SC-134 ausente — provisione bridge-lab com ether2 (RO) offline; a plataforma não cria infraestrutura.",
  rollback_automatico_hw_proibido:
    "Rollback automático proibido em hardware RB5009 lab — use rollback humano catalogado após pos_checagem_falhou.",
};

/** F2 CML IOS-XE HW (`lab-cml-iosxe-vlan*`) — ≠ RouterOS / Forti / simulador HTTP. */
const CML_IOSXE_VLAN_PRECHECK: Record<string, string> = {
  feature_set_nao_suporta_operacao:
    "Feature set do nó não homologado para VLAN L2 lab (IOL-XE router ou desconhecido) — bloqueio fail-closed do launch HW; não é falha de execução AWX. Exige candidato L2 com prova RO e tag cml_iosxe_vlan_l2_capable.",
  parametro_invalido_lab_cml_iosxe_vlan:
    "Parâmetros VLAN CML IOS-XE inválidos — revise vlan_id na faixa 3100–3110 e demais campos do plano.",
};

/** F2 Forti address_object (SC-FTG-W) — ≠ policy/NAT/rota/VDOM. */
const FORTIOS_ADDRESS_PRECHECK: Record<string, string> = {
  parametro_invalido_lab_fortios_address:
    "Parâmetros de address object Forti inválidos — use nome netops-lab-* e subnet/ip declarados; sem policy/NAT/rota/interface/VDOM.",
  f2_fortios_operacao_nao_permitida:
    "Operação Forti fora do catálogo address_object — policy, NAT, rota, interface e VDOM permanecem bloqueados.",
  f2_fortios_sessao_obrigatoria:
    "Sessão F2 Forti (SC-FTG-W) ausente ou inativa — escrita address_object exige sessão server-side dedicada.",
  f2_fortios_device_divergente:
    "Device do pré-check diverge do device da sessão/bind WRITE Forti — execução recusada (fail-closed).",
  f2_fortios_write_ausente:
    "Alias WRITE fortigate-lab-write ausente — sessão real SC-FTG-W bloqueada (PENDING_WRITE_CREDENTIAL).",
  f2_fortios_go_implicito_proibido:
    "GO_REAL_SESSION não pode ser alegado no create de sessão — exige pré-voo operacional humano (EXTERNAL intactos).",
  f2_fortios_sessao_expirada:
    "Sessão F2 Forti expirada (ends_at) — revogue e abra nova sessão dentro da janela; sem reutilizar sessão vencida.",
  f2_fortios_transicao_invalida:
    "Transição de estado F2 Forti inválida — FSM fail-closed; sem bypass PREPARED→EXECUTING.",
  PREPARED:
    "Operação address_object tipada PREPARED — ainda sem mutação; exige pré-voo e sessão server-side.",
  PENDING_RO_CREDENTIAL_RESEED:
    "Cofre RO não operacional (metadata pode estar ativa) — reseed pela UI até HTTP 200; valor nunca nesta mensagem.",
  PENDING_WRITE_CREDENTIAL:
    "Alias WRITE Forti ausente — cadastre via UI/cofre antes da sessão SC-FTG-W.",
  PENDING_SOD_EXECUTOR:
    "SoD strict: executor deve ser distinto do solicitante e do aprovador — sem contorno.",
  PENDING_WINDOW:
    "Janela de mudança ausente, fechada ou expirada — confirme ou reaprove antes do pré-voo.",
  PENDING_WINDOW_REAPPROVAL:
    "Janela de mudança expirada ou inválida — reaprovação humana obrigatória antes do pré-voo.",
  PENDING_WINDOW_NOT_OPEN:
    "Janela de mudança ainda não aberta — aguarde abertura ou ajuste a janela UTC no formulário.",
  PENDING_HW_HOMOLOGATION:
    "Playbook HW Forti address_object não homologado no catálogo — sessão bloqueada.",
  PLAYBOOK_HASH_DIVERGE:
    "content_hash do playbook HW diverge do tip — alinhar catálogo/PG (T1422) antes da sessão.",
  PRECHECK_PLAYBOOK_HASH_DIVERGE:
    "content_hash do playbook HW diverge do tip — alinhar catálogo/PG (T1422) antes da sessão.",
  PRECHECK_RO_VAULT_UNAVAILABLE:
    "OpenBao/caminho RO indisponível ou versão ilegível — restaure o cofre antes do pré-voo; valor nunca nesta mensagem.",
  PRECHECK_SESSION_EXPIRED:
    "Sessão F2 ultrapassou ends_at — revogue e abra nova; sem reutilizar sessão expirada.",
  PRECHECK_HOST_IDENTITY_DRIFT:
    "Pin TLS diverge do observado — revalide na UI (anti-TOFU); fingerprint completo nunca nesta mensagem.",
  PRECHECK_OBJECT_CONFLICT:
    "Objeto Address alvo em conflito ou já presente — resolva no lab antes da sessão.",
  PRECHECK_CONNECTIVITY_FAIL:
    "Conectividade TCP exata AWX→Forti :443 falhou — corrija allowlist mínima; sem CIDR amplo.",
  PRECHECK_PASS:
    "Pré-voo factual PASS — ainda exige GO_REAL_SESSION humano, sessão e allowlist; sem mutação automática.",
  GO_REAL_SESSION:
    "Pré-voo autoriza sessão real — ainda exige sessão server-side e decisão humana; sem botão de bypass.",
  NO_GO_REAL_SESSION:
    "Pré-voo NÃO autoriza sessão real — resolva bloqueios factuais; sem contorno de gate.",
  F2_PASS:
    "Sessão F2 concluída com sucesso (F2_PASS) — evidência sanitizada; sem reabrir mutação automática.",
  F2_ABORTED:
    "Sessão F2 abortada (F2_ABORTED) — cleanup e evidência obrigatórios; sem retry automático.",
  PASS:
    "Sessão F2 concluída com sucesso (F2_PASS) — evidência sanitizada; sem reabrir mutação automática.",
  ABORTED:
    "Sessão F2 abortada (F2_ABORTED) — cleanup e evidência obrigatórios; sem retry automático.",
};

const EXECUCAO_GERAL: Record<string, string> = {
  precheck_bloqueado:
    "Pré-checagem bloqueada — resolva conflitos, parâmetros ou guardas de laboratório antes de executar.",
  fora_da_janela:
    "Fora da janela de mudança — abra ou selecione uma janela válida (aborto operacional se persistir).",
  segregacao_funcoes: "Executor não pode ser o solicitante.",
  alvo_nao_laboratorio: "Dispositivo sem vínculo de laboratório homologado para este piloto.",
  awx_drift: "Catálogo de playbooks desalinhado do motor AWX — corrija o drift antes de executar.",
  motor_indisponivel: "Motor AWX indisponível — tente novamente após restabelecer o serviço.",
  launch_incerto:
    "O launch não confirmou se o job foi criado. A execução permanece em aberto e não há novo launch automático.",
  fora_do_piloto: "Playbook fora do piloto de laboratório homologado.",
  batfish_bloqueio_critico:
    "Validação Batfish com falha crítica e block_on_critical ativo — execução bloqueada.",
  batfish_gate_indisponivel:
    "Gate Batfish exigido (block_on_critical) mas sem veredito utilizável — execute a análise antes.",
  backup_ausente:
    "Backup recente do dispositivo ausente — capture evidência antes de executar (checklist SC-134).",
  playbook_nao_catalogado: "Playbook não encontrado no catálogo homologado.",
  playbook_inativo: "Playbook inativo ou não homologado para execução.",
  dispositivo_nao_encontrado: "Dispositivo alvo não encontrado neste escopo.",
  dispositivo_ambiguo:
    "Mais de um dispositivo ativo casa com o alvo do plano — execução recusada.",
  binding_lab_ambiguo:
    "Mais de um vínculo de laboratório ativo no mesmo dispositivo — execução recusada.",
  alvo_fora_da_faixa:
    "Dispositivo fora da faixa permitida (validação, endereço ou allowlist) — confirme que não é produção (P2-1).",
  allowlist_vazia: "Allowlist de destinos vazia neste ambiente — execução recusada.",
  limite_fornecedor: "Limite de escrita do fabricante/comando não autorizado para este escopo.",
  credencial_ausente:
    "Dispositivo sem credencial vinculada — use credencial RO de leitura no cadastro (distinta de WRITE).",
  credencial_write_ausente:
    "Credencial WRITE não provisionada na plataforma — escrita lab RouterOS exige roteiro manual offline; não confundir com credencial RO (SC-134).",
  callback_audiencia_ausente: "Callback AWX sem audiência configurada — execução recusada.",
  claim_callback_indisponivel: "Claim de callback AWX indisponível — tente novamente.",
  acesso_negado: "Acesso negado para esta operação.",
  autenticacao_necessaria: "Sessão ausente ou inválida.",
  sem_escopo: "Organização ou ambiente ativo ausente.",
  requisicao_malformada: "Requisição malformada — revise os campos obrigatórios.",
  schema_invalido: "Corpo não confere com o schema da rota.",
  nao_autorizado: "Operação não autorizada neste escopo.",
  not_found: "Recurso não encontrado neste escopo.",
  plano_nao_encontrado: "Plano não encontrado neste escopo.",
  execucao_nao_encontrada: "Execução não encontrada neste escopo.",
  sessao_nao_encontrada: "Sessão de escrita não encontrada neste escopo.",
  content_hash_obrigatorio: "content_hash do playbook é obrigatório para homologar.",
  playbook_nao_lab_only: "Playbook fora de lab_only — homologação recusada.",
  preview_hash_divergente: "Hash do preview não confere com o plano submetido.",
  conflito_imperativo_pendente: "Há conflito impeditivo pendente — resolva antes de aprovar.",
  plano_expirado: "Plano vencido — aprovação e reprovação manuais não seguem depois do prazo.",
  auto_aprovacao_negada: "A mesma pessoa não pode decidir o plano que criou sob a política estrita.",
  invalid_state_transition: "Transição de estado não permitida para o status atual.",
  correlation_id_cliente: "O pedido não pode enviar correlation_id — a correlação é definida pelo servidor.",
  fortios_tls_validate_desligado: "fortios_tls_validate não pode ser desligado no pedido de execução.",
  type_nao_ipmask: "Address object Forti só aceita type ipmask.",
  ssh_known_host_divergente:
    "ssh_known_host_entry não confere com o pin cadastrado do device.",
  f2_fortios_backup_ref_obrigatorio: "Sessão F2 Forti exige referência de backup sanitizada.",
  f2_fortios_sessao_ativa_existente:
    "Já existe sessão F2 Forti ativa neste device — revogue a atual antes de abrir outra.",
  sem_permissao: "Sem permissão para usar esta credencial no launch.",
  credencial_inexistente:
    "Credencial ausente ou incompleta para o launch — o valor não aparece nesta mensagem.",
  credencial_revogada: "Credencial revogada — o launch não usa credencial inativa.",
  credencial_de_outro_ambiente: "Credencial de outro ambiente — o launch foi recusado.",
  cofre_indisponivel: "Cofre indisponível — o launch não segue sem o segredo.",
  segredo_inexistente: "Segredo ausente no cofre — o launch foi recusado sem expor o valor.",
  plataforma_nao_fortios: "Device não é plataforma FortiOS — bind WRITE recusado.",
  alvo_nao_laboratorio_fortios: "Device sem vínculo de laboratório Forti address_object.",
  plataforma_nao_iosxe: "Device não é plataforma IOS-XE — bind WRITE CML recusado.",
  alvo_nao_laboratorio_cml_iosxe: "Device sem vínculo de laboratório CML IOS-XE.",
  device_sem_credencial: "Device sem credencial vinculada para o bind.",
  credencial_ro_ausente: "Alias RO ausente — bind WRITE recusado.",
  credencial_write_igual_ro: "Alias WRITE não pode ser o mesmo da credencial RO.",
  device_ja_apontando_write: "Device já aponta para o alias WRITE — bind recusado.",
  device_credencial_nao_e_ro: "Credencial atual do device não é o alias RO esperado.",
  credencial_ro_restore_invalida: "Restore RO recusado — credencial de retorno inválida.",
  restore_nao_e_alias_ro: "Restore não voltou ao alias RO.",
  restore_deixou_write_como_primary: "Restore deixou o alias WRITE como primário.",
  restore_alias_inesperado: "Restore terminou em alias inesperado.",
  cml_write_persistente_proibido:
    "O device já aponta para o alias WRITE fora da janela temporária — bind recusado.",
  cml_write_correlation_obrigatoria: "Correlation da sessão de binding CML ausente ou inválida.",
  cml_write_correlation_divergente: "Correlation não confere com o binding WRITE em curso.",
  cml_write_device_divergente: "Device da sessão F2 CML não confere com o alvo.",
  cml_write_ja_em_curso: "Já existe um binding WRITE temporário nesta sessão.",
  cml_write_transicao_ja_consumida: "Esta sessão já consumiu a transição RO→WRITE deste propósito.",
  cml_write_inconsistente_bloqueado:
    "Restore RO falhou — binding bloqueado até recuperação; sem PASS.",
  cml_sessao_ativa_existente: "Já existe uma sessão F2 CML ativa para este device.",
  cml_sessao_revogada: "Sessão F2 CML revogada — execução recusada.",
  cml_rollback_sem_execucao: "Rollback WRITE só depois da execução ter restaurado o alias RO.",
  cml_cleanup_pendente: "Cleanup pendente — revogação recusada enquanto o alias WRITE não voltou ao RO.",
  f2_cml_iosxe_sessao_expirada: "Sessão F2 CML expirada — abra outra sessão; sem reutilizar a janela vencida.",
};

/** Gate SC-134 (D-C-01 B) — estados expostos à UI antes da auth de sessão escrita. */
const SC134_OPERACIONAL: Record<string, string> = {
  sessao_escrita_nao_autorizada:
    "SC-134-R é somente leitura. A escrita SC-134 exige sessão de escrita própria e autorizada, distinta de SC-134-R (D-C-01 B). A leitura não libera WRITE, firewall nem outras operações.",
  sc134_sessao_ativa_existente:
    "Já existe sessão SC-134 ativa neste device — revogue a atual antes de abrir outra.",
  live_precheck_inativo:
    "Pré-checagem ao vivo (GET bridge/port/VLAN) inativa — gate SC-134 fechado; vale só validação estrutural do plano.",
  live_precheck_skipped_until_sc134:
    "Pré-checagem ao vivo omitida até autorização SC-134 — resultado estrutural do plano permanece válido para revisão.",
  sc134r_pre_requisito_ausente:
    "Gate SC-134-R (leitura RB5009) não verde — escrita bloqueada (aborto P2-7; checklist SC-134).",
};

/**
 * Abortos mandatórios P2 (checklist `docs/runbooks/checklist-sessao-sc-134.md`).
 * Códigos `p2_N` são orientação UI/runbook; muitos mapeiam para códigos canônicos de execute.
 */
const ABORTO_P2: Record<string, string> = {
  p2_1:
    "Aborto P2-1: dúvida de alvo produção — pare e confirme laboratório antes de qualquer launch.",
  p2_2:
    "Aborto P2-2: fingerprint TLS divergente — pare; não aceitar identidade nova (TOFU) nesta sessão.",
  p2_3:
    "Aborto P2-3: pré-checagem vermelha, vlan_id fora 3000–3010 ou conflito VLAN/porta — pare.",
  p2_4:
    "Aborto P2-4: drift AWX, motor indisponível ou hash ≠ catálogo — pare.",
  p2_5:
    "Aborto P2-5: operação fora do modelo bridge/VLAN lab homologado — pare.",
  p2_6:
    "Aborto P2-6: alteração de nftables/allowlist sem autorização nomeada (D-7-11) — pare.",
  p2_7:
    "Aborto P2-7: escrita sem SC-134-R verde ou sem auth de sessão escrita nomeada — pare.",
  p2_8:
    "Aborto P2-8: risco de segredo ou dump REST em evidência/chat/git — pare a publicação.",
};

const TODOS_CODIGOS: Record<string, string> = {
  ...ROUTEROS_VLAN_PRECHECK,
  ...CML_IOSXE_VLAN_PRECHECK,
  ...FORTIOS_ADDRESS_PRECHECK,
  ...EXECUCAO_GERAL,
  ...SC134_OPERACIONAL,
  ...ABORTO_P2,
};

function normalizarCodigoP2(codigo: string): string | null {
  const lower = codigo.toLowerCase();
  if (ABORTO_P2[lower]) return lower;
  const m = /^p2[-_]?(\d)$/i.exec(codigo.trim());
  if (m) return `p2_${m[1]}`;
  const aborto = /^aborto_p2[-_](\d)$/i.exec(lower);
  if (aborto) return `p2_${aborto[1]}`;
  return null;
}

export function mensagemAbortoP2(codigo: string): string {
  const key = normalizarCodigoP2(codigo);
  if (key && ABORTO_P2[key]) return ABORTO_P2[key];
  return "Aborto operacional P2 — consulte o checklist SC-134 e pare a sessão.";
}

export function mensagemErroPrecheckAutomacao(codigo: string): string {
  const p2 = normalizarCodigoP2(codigo);
  if (p2 && ABORTO_P2[p2]) return ABORTO_P2[p2];
  return TODOS_CODIGOS[codigo] ?? "Não foi possível concluir a transição.";
}

/**
 * Código estável do corpo `{ error, code? }`.
 * No 404 de leitura, `code` é o alias `not_found` e `error` é o código de domínio.
 */
/** Recusa de reprovar, cancelar ou aprovar. Não é mensagem de sucesso. */
export function mensagemRecusaAcao(body: { code?: string; error?: string }): string {
  const codigo = codigoErroApi(body);
  return codigo ? mensagemErroPrecheckAutomacao(codigo) : "Não foi possível concluir a transição.";
}

export function codigoErroApi(body: { code?: string; error?: string }): string | undefined {
  if (body.code && body.code !== "not_found") return body.code;
  if (typeof body.error === "string" && body.error.length > 0) return body.error;
  return body.code;
}

/** Texto fixo do banner quando playbook/plano RouterOS VLAN está sob gate SC-134 fechado. */
export function textoBannerSc134Inativo(): string {
  return (
    SC134_OPERACIONAL.sessao_escrita_nao_autorizada
    ?? "Sessão de escrita SC-134 não autorizada — pré-checagem ao vivo inativa até auth PM."
  );
}

/** Lista curta de pré-requisitos exibida no painel operacional (sem segredos). */
export function itensChecklistSc134Ui(): readonly string[] {
  return [
    "SC-134-R é leitura; evidência de leitura não autoriza escrita.",
    "SC-134 é escrita e só vale com sessão de escrita própria e autorizada, distinta de SC-134-R.",
    "Janela de mudança ativa e backup recente registrado.",
    "Credencial WRITE só via roteiro manual — RO de leitura não autoriza escrita.",
    "Abortos P2: pare ante drift AWX, fingerprint divergente ou dúvida de produção.",
  ] as const;
}

/** Códigos RouterOS VLAN (estrutural + live + pós-check) expostos à UI. */
export const CODIGOS_ROUTEROS_VLAN_UI = Object.keys(ROUTEROS_VLAN_PRECHECK);

/** Códigos F2 CML IOS-XE VLAN HW (feature set + parâmetros) expostos à UI. */
export const CODIGOS_CML_IOSXE_VLAN_UI = Object.keys(CML_IOSXE_VLAN_PRECHECK);

/** Códigos F2 Forti address_object / SC-FTG-W (live + FSM + campanha) expostos à UI. */
export const CODIGOS_FORTIOS_ADDRESS_UI = Object.keys(FORTIOS_ADDRESS_PRECHECK);

export const CODIGOS_SC134_OPERACIONAL_UI = Object.keys(SC134_OPERACIONAL);

export const CODIGOS_ABORTO_P2_UI = Object.keys(ABORTO_P2);

export const CODIGOS_EXECUCAO_GERAL_UI = Object.keys(EXECUCAO_GERAL);
