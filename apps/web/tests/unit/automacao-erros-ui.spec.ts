import { describe, expect, it } from "vitest";

import {
  CODIGOS_ABORTO_P2_UI,
  CODIGOS_CML_IOSXE_VLAN_UI,
  CODIGOS_EXECUCAO_GERAL_UI,
  CODIGOS_FORTIOS_ADDRESS_UI,
  CODIGOS_ROUTEROS_VLAN_UI,
  CODIGOS_SC134_OPERACIONAL_UI,
  codigoErroApi,
  itensChecklistSc134Ui,
  mensagemAbortoP2,
  mensagemErroPrecheckAutomacao,
  mensagemRecusaAcao,
  textoBannerSc134Inativo,
} from "../../lib/automacao/erros-ui.js";

describe("mensagemErroPrecheckAutomacao", () => {
  it("mapeia códigos live RouterOS VLAN em português", () => {
    expect(mensagemErroPrecheckAutomacao("routeros_bridge_ausente")).toMatch(/bridge/i);
    expect(mensagemErroPrecheckAutomacao("routeros_acesso_admin_falhou")).toMatch(/HTTPS REST/i);
    expect(mensagemErroPrecheckAutomacao("routeros_acesso_admin_falhou")).toMatch(/conectividade/i);
    expect(mensagemErroPrecheckAutomacao("routeros_acesso_admin_falhou")).not.toMatch(/reachability/i);
    expect(mensagemErroPrecheckAutomacao("pos_checagem_divergente_routeros_vlan")).toMatch(/Pós-checagem/i);
  });

  it("mapeia códigos gerais de execução lab", () => {
    expect(mensagemErroPrecheckAutomacao("cofre_indisponivel")).toMatch(/Cofre/i);
    expect(mensagemErroPrecheckAutomacao("segredo_inexistente")).not.toMatch(/token|senha|password/i);
    expect(mensagemErroPrecheckAutomacao("f2_fortios_sessao_ativa_existente")).toMatch(/sessão/i);
    expect(mensagemErroPrecheckAutomacao("backup_ausente")).toMatch(/backup/i);
    expect(mensagemErroPrecheckAutomacao("awx_drift")).toMatch(/drift/i);
    expect(mensagemErroPrecheckAutomacao("precheck_bloqueado")).toMatch(/Pré-checagem bloqueada/i);
  });

  it("diferencia credencial RO ausente de WRITE ausente", () => {
    expect(mensagemErroPrecheckAutomacao("credencial_ausente")).toMatch(/RO|leitura/i);
    expect(mensagemErroPrecheckAutomacao("credencial_write_ausente")).toMatch(/WRITE/i);
    expect(mensagemErroPrecheckAutomacao("credencial_ausente")).not.toMatch(/roteiro manual offline/i);
  });

  it("mapeia T1283/T1285 rollback HW e baseline lab", () => {
    expect(mensagemErroPrecheckAutomacao("rollback_automatico_hw_proibido")).toMatch(/automático/i);
    expect(mensagemErroPrecheckAutomacao("lab_baseline_ausente")).toMatch(/bridge-lab/i);
  });

  it("mapeia códigos F2 CML IOS-XE (feature set + parâmetros)", () => {
    expect(mensagemErroPrecheckAutomacao("feature_set_nao_suporta_operacao")).toMatch(
      /Feature set|IOL-XE|VLAN L2|fail-closed/i,
    );
    expect(mensagemErroPrecheckAutomacao("feature_set_nao_suporta_operacao")).toMatch(
      /não é falha de execução|cml_iosxe_vlan_l2_capable/i,
    );
    expect(mensagemErroPrecheckAutomacao("parametro_invalido_lab_cml_iosxe_vlan")).toMatch(
      /3100|3110|CML/i,
    );
    expect(CODIGOS_CML_IOSXE_VLAN_UI).toContain("feature_set_nao_suporta_operacao");
    expect(CODIGOS_CML_IOSXE_VLAN_UI).toContain("parametro_invalido_lab_cml_iosxe_vlan");
  });

  it("mapeia códigos SC-FTG-W Forti (live / FSM / campanha) sem segredo", () => {
    expect(mensagemErroPrecheckAutomacao("PENDING_RO_CREDENTIAL_RESEED")).toMatch(
      /reseed|cofre RO/i,
    );
    expect(mensagemErroPrecheckAutomacao("PENDING_SOD_EXECUTOR")).toMatch(/SoD/i);
    expect(mensagemErroPrecheckAutomacao("PENDING_WINDOW")).toMatch(/janela/i);
    expect(mensagemErroPrecheckAutomacao("PLAYBOOK_HASH_DIVERGE")).toMatch(
      /content_hash|T1422/i,
    );
    expect(mensagemErroPrecheckAutomacao("PRECHECK_PASS")).toMatch(/PRECHECK_PASS|pré-voo/i);
    expect(mensagemErroPrecheckAutomacao("NO_GO_REAL_SESSION")).toMatch(/NÃO autoriza|NO_GO/i);
    expect(mensagemErroPrecheckAutomacao("F2_PASS")).toMatch(/F2_PASS/i);
    expect(mensagemErroPrecheckAutomacao("F2_ABORTED")).toMatch(/F2_ABORTED/i);
    expect(mensagemErroPrecheckAutomacao("PREPARED")).toMatch(/PREPARED/i);
    expect(CODIGOS_FORTIOS_ADDRESS_UI).toEqual(
      expect.arrayContaining([
        "PENDING_RO_CREDENTIAL_RESEED",
        "PENDING_SOD_EXECUTOR",
        "PENDING_WINDOW",
        "PLAYBOOK_HASH_DIVERGE",
        "PRECHECK_PASS",
        "NO_GO_REAL_SESSION",
        "F2_PASS",
        "F2_ABORTED",
        "PREPARED",
      ]),
    );
    for (const c of [
      "PENDING_RO_CREDENTIAL_RESEED",
      "NO_GO_REAL_SESSION",
      "F2_PASS",
    ]) {
      const m = mensagemErroPrecheckAutomacao(c);
      expect(m.toLowerCase()).not.toMatch(/bearer |eyj|-----begin/);
      expect(m).not.toMatch(/\b[a-f0-9]{64}\b/i);
    }
  });

  it("mapeia gate SC-134 / sessão escrita não autorizada", () => {
    expect(mensagemErroPrecheckAutomacao("sessao_escrita_nao_autorizada")).toMatch(/SC-134/i);
    expect(mensagemErroPrecheckAutomacao("sc134_sessao_ativa_existente")).toMatch(/SC-134/i);
    expect(mensagemErroPrecheckAutomacao("sessao_escrita_nao_autorizada")).toMatch(/D-C-01/i);
    expect(mensagemErroPrecheckAutomacao("sc134r_pre_requisito_ausente")).toMatch(/SC-134-R/i);
    expect(textoBannerSc134Inativo()).toBe(
      mensagemErroPrecheckAutomacao("sessao_escrita_nao_autorizada"),
    );
  });

  it("mapeia abortos P2 com referência ao checklist", () => {
    for (const key of CODIGOS_ABORTO_P2_UI) {
      expect(mensagemErroPrecheckAutomacao(key)).toMatch(/P2-/);
    }
    expect(mensagemErroPrecheckAutomacao("p2-7")).toMatch(/SC-134-R|sessão escrita/i);
    expect(mensagemAbortoP2("aborto_p2_4")).toMatch(/drift AWX/i);
  });

  it("fallback fail-closed para código desconhecido", () => {
    expect(mensagemErroPrecheckAutomacao("codigo_inexistente")).toMatch(/transição/i);
    expect(mensagemAbortoP2("p2_99")).toMatch(/checklist SC-134/i);
  });

  it("expõe listas de códigos para UI", () => {
    expect(CODIGOS_ROUTEROS_VLAN_UI).toContain("bridge_vlan_ambigua");
    expect(CODIGOS_ROUTEROS_VLAN_UI).toContain("pos_checagem_divergente_routeros_vlan");
    expect(CODIGOS_SC134_OPERACIONAL_UI).toContain("live_precheck_inativo");
    expect(CODIGOS_EXECUCAO_GERAL_UI).toContain("fora_da_janela");
    expect(itensChecklistSc134Ui().length).toBeGreaterThanOrEqual(4);
    expect(CODIGOS_EXECUCAO_GERAL_UI).toContain("ssh_known_host_divergente");
    expect(CODIGOS_EXECUCAO_GERAL_UI).toContain("acesso_negado");
  });

  it("trata códigos HTTP de execução e o alias not_found", () => {
    expect(mensagemErroPrecheckAutomacao("ssh_known_host_divergente")).toMatch(/pin cadastrado/i);
    expect(mensagemErroPrecheckAutomacao("ssh_known_host_divergente")).not.toMatch(/[0-9a-f]{32}/i);
    expect(mensagemErroPrecheckAutomacao("correlation_id_cliente")).toMatch(/servidor/i);
    expect(mensagemErroPrecheckAutomacao("fortios_tls_validate_desligado")).toMatch(/desligado/i);
    expect(mensagemErroPrecheckAutomacao("type_nao_ipmask")).toMatch(/ipmask/i);
    expect(mensagemErroPrecheckAutomacao("acesso_negado")).toMatch(/negado/i);
    expect(mensagemErroPrecheckAutomacao("plano_expirado")).toMatch(/vencido/i);
    expect(mensagemErroPrecheckAutomacao("auto_aprovacao_negada")).toMatch(/não pode decidir/i);
    expect(mensagemErroPrecheckAutomacao("conflito_imperativo_pendente")).toMatch(/conflito impeditivo/i);
    expect(mensagemErroPrecheckAutomacao("f2_fortios_write_ausente")).toMatch(/WRITE/i);
    expect(codigoErroApi({ code: "not_found", error: "plano_nao_encontrado" })).toBe(
      "plano_nao_encontrado",
    );
    expect(codigoErroApi({ error: "acesso_negado" })).toBe("acesso_negado");
    expect(codigoErroApi({ code: "fora_da_janela", error: "fora_da_janela" })).toBe(
      "fora_da_janela",
    );
    expect(codigoErroApi({})).toBeUndefined();
  });

  it("recusa de reprovar ou cancelar não parece sucesso", () => {
    const conflito = mensagemRecusaAcao({ code: "conflito_imperativo_pendente" });
    const vencido = mensagemRecusaAcao({ error: "plano_expirado", code: "plano_expirado" });
    const sod = mensagemRecusaAcao({ error: "auto_aprovacao_negada", code: "auto_aprovacao_negada" });
    const vazio = mensagemRecusaAcao({});
    for (const texto of [conflito, vencido, sod, vazio]) {
      expect(texto).not.toMatch(/sucesso|aprovado|cancelado/i);
    }
    expect(conflito).toMatch(/conflito impeditivo/i);
    expect(vencido).toMatch(/vencido/i);
    expect(sod).toMatch(/não pode decidir/i);
    expect(vazio).toMatch(/transição/i);
  });
});
