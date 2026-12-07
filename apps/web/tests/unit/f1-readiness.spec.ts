import { describe, expect, it } from "vitest";
import { MATRIX } from "@netops/contracts";
import {
  ACAO_SUGERIDA_F1,
  DESCRICAO_F1_LAB,
  F1_LAB_KINDS,
  F1_OPERATIONAL_STATES,
  F1_RBAC_ACTIONS,
  F1_READYNESS_STATES,
  MENSAGEM_F1_AUTH_FAILURE,
  MENSAGEM_F1_CARREGANDO,
  MENSAGEM_F1_EMPTY,
  MENSAGEM_F1_SESSAO_NAO_AUTORIZADA,
  MENSAGEM_F1_VEREDITO_TECNICO,
  ROTULO_F1_LAB,
  ROTULO_F1_READYNESS,
  TOM_VISUAL_F1_LAB,
  acaoSugeridaF1,
  copyF1SugereEscrita,
  ehAlvoF1,
  ehEstadoF1Alerta,
  estadoF1DeContexto,
  estadoF1DeOperacional,
  estadoF1DeVeredito,
  labKindDePlataforma,
  mensagemF1BloqueioEscrita,
  mensagemF1DeVeredito,
  mensagemF1VereditoTecnico,
  textoF1VazaSegredo,
} from "@/lib/devices/f1-readiness.js";

describe("f1-readiness", () => {
  it("mapeia vereditos para estados honestos", () => {
    expect(estadoF1DeVeredito("success")).toBe("read_complete");
    expect(estadoF1DeVeredito("host_identity_pending")).toBe("awaiting_host_identity");
    expect(estadoF1DeVeredito("auth_failure")).toBe("awaiting_ro_credential");
    expect(estadoF1DeVeredito("credential_version_unavailable")).toBe(
      "awaiting_ro_credential",
    );
    expect(estadoF1DeVeredito("target_out_of_range")).toBe("blocked_by_policy");
    expect(estadoF1DeVeredito("insufficient_authorization")).toBe("blocked_by_policy");
    expect(estadoF1DeVeredito("unreachable")).toBe("read_failed");
    expect(estadoF1DeVeredito("timeout")).toBe("read_failed");
    expect(estadoF1DeVeredito("tls_or_cert_error")).toBe("read_failed");
    expect(estadoF1DeVeredito("protocol_unavailable")).toBe("read_failed");
    expect(estadoF1DeVeredito(null)).toBe("ready_to_configure");
  });

  it("mapeia estados operacionais documentais (credential/destination/host_identity)", () => {
    expect(estadoF1DeOperacional("credential_pending")).toBe("awaiting_ro_credential");
    expect(estadoF1DeOperacional("destination_pending")).toBe("awaiting_destination");
    expect(estadoF1DeOperacional("host_identity_pending")).toBe("awaiting_host_identity");
    expect(estadoF1DeOperacional("discovery_partial")).toBe("discovery_partial");
    expect(estadoF1DeOperacional("blocked_by_policy")).toBe("blocked_by_policy");
    expect(estadoF1DeOperacional("validate_success")).toBe("read_complete");
    expect(estadoF1DeOperacional("cleanup_confirmed")).toBe("cleanup_done");
    expect(estadoF1DeOperacional("readiness")).toBe("ready_to_configure");
    for (const op of F1_OPERATIONAL_STATES) {
      expect(F1_READYNESS_STATES).toContain(estadoF1DeOperacional(op));
    }
  });

  it("contexto: sessão, destino e credencial têm precedência sobre veredito", () => {
    expect(
      estadoF1DeContexto({ sessaoAutorizada: false, veredito: "success" }),
    ).toBe("blocked_by_policy");
    expect(
      estadoF1DeContexto({
        sessaoAutorizada: true,
        destinoCompleto: false,
        temCredencialRo: true,
        veredito: "success",
      }),
    ).toBe("awaiting_destination");
    expect(
      estadoF1DeContexto({
        destinoCompleto: true,
        temCredencialRo: false,
        veredito: "success",
      }),
    ).toBe("awaiting_ro_credential");
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "host_identity_pending",
      }),
    ).toBe("awaiting_host_identity");
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "auth_failure",
      }),
    ).toBe("awaiting_ro_credential");
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "insufficient_authorization",
      }),
    ).toBe("blocked_by_policy");
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "success",
        discoveryPartial: true,
      }),
    ).toBe("discovery_partial");
  });

  it("success com discovery.partial vira discovery_partial (CML sem JWT)", () => {
    expect(estadoF1DeVeredito("success", { discoveryPartial: true })).toBe(
      "discovery_partial",
    );
    expect(estadoF1DeVeredito("success", { discoveryPartial: false })).toBe(
      "read_complete",
    );
    expect(estadoF1DeVeredito("success", {})).toBe("read_complete");
    expect(
      estadoF1DeVeredito("host_identity_pending", { discoveryPartial: true }),
    ).toBe("awaiting_host_identity");
  });

  it("separa CML controller, IOS-XE e FortiGate", () => {
    expect(labKindDePlataforma("cml")).toBe("cml_controller");
    expect(labKindDePlataforma("ios-xe")).toBe("ios_xe_node");
    expect(labKindDePlataforma("fortios")).toBe("fortigate_appliance");
    expect(labKindDePlataforma("routeros")).toBeNull();
    expect(ehAlvoF1("fortios")).toBe(true);
    expect(ehAlvoF1("routeros")).toBe(false);

    expect(ROTULO_F1_LAB.cml_controller).toMatch(/Controller CML/);
    expect(ROTULO_F1_LAB.ios_xe_node).toMatch(/IOS-XE/);
    expect(ROTULO_F1_LAB.fortigate_appliance).toMatch(/FortiGate/);
    expect(DESCRICAO_F1_LAB.cml_controller).toMatch(/≠|não é o nó/i);
    expect(DESCRICAO_F1_LAB.ios_xe_node).toMatch(/distinto do controller/i);
    expect(DESCRICAO_F1_LAB.fortigate_appliance).toMatch(/ubuntu/i);

    // Rótulos distintos — não confundir os três alvos.
    const rotulos = F1_LAB_KINDS.map((k) => ROTULO_F1_LAB[k]);
    expect(new Set(rotulos).size).toBe(3);
  });

  it("usa tons visuais distintos por alvo (acessível com rótulo textual)", () => {
    const borders = F1_LAB_KINDS.map((k) => TOM_VISUAL_F1_LAB[k].border);
    expect(new Set(borders).size).toBe(3);
    for (const k of F1_LAB_KINDS) {
      expect(ROTULO_F1_LAB[k].length).toBeGreaterThan(0);
    }
  });

  it("auth_failure não vaza detalhe de token/JWT/senha", () => {
    const msg = mensagemF1DeVeredito("auth_failure", "fortigate_appliance");
    expect(msg).toBe(MENSAGEM_F1_AUTH_FAILURE);
    expect(msg.toLowerCase()).not.toMatch(/token|jwt|senha|password|secret|pem/);
    expect(copyF1SugereEscrita(msg)).toBe(false);
    expect(textoF1VazaSegredo(msg)).toBe(false);
  });

  it("insufficient_authorization e sessão não autorizada sem eco de claim", () => {
    const msg = mensagemF1DeVeredito("insufficient_authorization", "cml_controller");
    expect(msg).toMatch(/Bloqueado por política/);
    expect(textoF1VazaSegredo(msg)).toBe(false);
    expect(textoF1VazaSegredo(MENSAGEM_F1_SESSAO_NAO_AUTORIZADA)).toBe(false);
    expect(MENSAGEM_F1_SESSAO_NAO_AUTORIZADA.toLowerCase()).not.toMatch(
      /authorization:|bearer |eyj/,
    );
    expect(copyF1SugereEscrita(MENSAGEM_F1_SESSAO_NAO_AUTORIZADA)).toBe(false);
  });

  it("toast success parcial não afirma leitura RO concluída", () => {
    const completo = mensagemF1DeVeredito("success", "cml_controller");
    expect(completo).toMatch(/Leitura RO concluída/);
    const parcial = mensagemF1DeVeredito("success", "cml_controller", {
      discoveryPartial: true,
    });
    expect(parcial).toMatch(/parcial/i);
    expect(parcial).not.toMatch(/Leitura RO concluída/);
    expect(copyF1SugereEscrita(parcial)).toBe(false);
  });

  it("bloqueia sugestão de escrita / AWX / allowlist apply", () => {
    for (const lab of F1_LAB_KINDS) {
      const msg = mensagemF1BloqueioEscrita(lab);
      expect(msg).toMatch(/somente leitura/i);
      expect(msg).toMatch(/Não há launch/i);
      expect(copyF1SugereEscrita(msg)).toBe(false);
    }
    for (const estado of F1_READYNESS_STATES) {
      const acao = acaoSugeridaF1(estado);
      expect(ACAO_SUGERIDA_F1[estado]).toBe(acao);
      expect(copyF1SugereEscrita(acao)).toBe(false);
      expect(copyF1SugereEscrita(ROTULO_F1_READYNESS[estado])).toBe(false);
      expect(textoF1VazaSegredo(acao)).toBe(false);
    }
    expect(copyF1SugereEscrita("Dispare AWX para aplicar VLAN")).toBe(true);
    expect(copyF1SugereEscrita("Aplicar allowlist no host")).toBe(true);
  });

  it("mensagemF1DeVeredito cobre sucesso e identidade sem TOFU", () => {
    expect(mensagemF1DeVeredito("success", "cml_controller")).toMatch(/Leitura RO/);
    expect(mensagemF1DeVeredito("host_identity_pending", "ios_xe_node")).toMatch(
      /sem TOFU/i,
    );
  });

  it("alias cml-iosxe-lab-ro ausente → awaiting_ro_credential (PENDING_AUTH)", () => {
    // Alias lógico ausente no cofre: UI mapeia credential_pending; sem JWT do controller.
    expect(
      estadoF1DeContexto({
        sessaoAutorizada: true,
        destinoCompleto: true,
        temCredencialRo: false,
        veredito: null,
      }),
    ).toBe("awaiting_ro_credential");
    expect(estadoF1DeOperacional("credential_pending")).toBe(
      "awaiting_ro_credential",
    );
    expect(labKindDePlataforma("ios-xe")).toBe("ios_xe_node");
    expect(labKindDePlataforma("cml")).toBe("cml_controller");
    expect(labKindDePlataforma("ios-xe")).not.toBe(labKindDePlataforma("cml"));
    const msgCred = mensagemF1DeVeredito("auth_failure", "ios_xe_node");
    expect(msgCred).toBe(MENSAGEM_F1_AUTH_FAILURE);
    expect(msgCred.toLowerCase()).not.toMatch(/jwt|bearer|cml-controller/);
    expect(copyF1SugereEscrita(ACAO_SUGERIDA_F1.awaiting_ro_credential)).toBe(
      false,
    );
  });

  it("method_incompatible no nó IOS-XE → blocked_by_policy (sem fallback JWT)", () => {
    expect(estadoF1DeVeredito("method_incompatible")).toBe("blocked_by_policy");
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "method_incompatible",
      }),
    ).toBe("blocked_by_policy");
    const msg = mensagemF1DeVeredito("method_incompatible", "ios_xe_node");
    expect(msg).toMatch(/Bloqueado por política|política/i);
    expect(textoF1VazaSegredo(msg)).toBe(false);
    expect(copyF1SugereEscrita(msg)).toBe(false);
  });

  it("discovery parcial no nó IOS-XE não afirma leitura completa", () => {
    expect(
      estadoF1DeContexto({
        temCredencialRo: true,
        destinoCompleto: true,
        veredito: "success",
        discoveryPartial: true,
      }),
    ).toBe("discovery_partial");
    const parcial = mensagemF1DeVeredito("success", "ios_xe_node", {
      discoveryPartial: true,
    });
    expect(parcial).toMatch(/parcial/i);
    expect(parcial).not.toMatch(/Leitura RO concluída/);
    expect(parcial).toMatch(/IOS-XE/);
    expect(parcial).not.toMatch(/Controller CML/);
  });

  it("RBAC F1: ações declaradas na matriz (sem inventar WRITE/AWX)", () => {
    for (const action of F1_RBAC_ACTIONS) {
      expect(action in MATRIX, `${action} deve existir na matriz`).toBe(true);
    }
    expect("awx.launch" in MATRIX).toBe(false);
    expect("credential.write" in MATRIX).toBe(false);
    // leitor não cria credencial nem gerencia destino
    expect(MATRIX["credential.create"].has("leitor")).toBe(false);
    expect(MATRIX["destination.manage"].has("leitor")).toBe(false);
    expect(MATRIX["device.validate"].has("leitor")).toBe(false);
    expect(MATRIX["device.host_identity.confirm"].has("leitor")).toBe(false);
    // engenheiro cobre o fluxo RO F1
    expect(MATRIX["credential.create"].has("engenheiro")).toBe(true);
    expect(MATRIX["credential.read"].has("engenheiro")).toBe(true);
    expect(MATRIX["device.create"].has("engenheiro")).toBe(true);
    expect(MATRIX["device.read"].has("engenheiro")).toBe(true);
    expect(MATRIX["device.validate"].has("engenheiro")).toBe(true);
    expect(MATRIX["device.host_identity.confirm"].has("engenheiro")).toBe(true);
    expect(MATRIX["destination.read"].has("engenheiro")).toBe(true);
  });

  it("textoF1VazaSegredo detecta Authorization/JWT/Bearer no DOM", () => {
    expect(textoF1VazaSegredo("Authorization: Bearer abcdefghijk")).toBe(true);
    expect(
      textoF1VazaSegredo(
        "token=" + "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepad",
      ),
    ).toBe(true);
    expect(textoF1VazaSegredo("api_token: supersecreto123")).toBe(true);
    expect(textoF1VazaSegredo(MENSAGEM_F1_AUTH_FAILURE)).toBe(false);
    expect(textoF1VazaSegredo("F1 · Controller CML (≠ nó IOS-XE)")).toBe(false);
  });

  it("vereditos técnicos → read_failed com copy ADR-0021 sem segredo", () => {
    for (const v of [
      "unreachable",
      "timeout",
      "tls_or_cert_error",
      "protocol_unavailable",
    ] as const) {
      expect(estadoF1DeVeredito(v)).toBe("read_failed");
      expect(ehEstadoF1Alerta("read_failed")).toBe(true);
      const msg = mensagemF1VereditoTecnico(v);
      expect(msg).toBe(MENSAGEM_F1_VEREDITO_TECNICO[v]);
      expect(textoF1VazaSegredo(msg!)).toBe(false);
      expect(copyF1SugereEscrita(msg!)).toBe(false);
      expect(mensagemF1DeVeredito(v, "cml_controller")).toMatch(/falhou/i);
    }
    expect(mensagemF1VereditoTecnico("success")).toBeNull();
    expect(ehEstadoF1Alerta("ready_to_configure")).toBe(false);
    expect(ehEstadoF1Alerta("blocked_by_policy")).toBe(true);
    expect(textoF1VazaSegredo(MENSAGEM_F1_CARREGANDO)).toBe(false);
    expect(textoF1VazaSegredo(MENSAGEM_F1_EMPTY)).toBe(false);
    expect(MENSAGEM_F1_EMPTY).toMatch(/Nenhuma validação/i);
  });
});
