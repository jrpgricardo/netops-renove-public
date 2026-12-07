import { describe, expect, it } from "vitest";
import {
  F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  F2_FORTIOS_ADDRESS_OBJECT_PREPARED,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
  F2_FORTIOS_EXECUTION_VERDICT,
  F2_FORTIOS_GATE_ID,
  F2_FORTIOS_LAB_CLASS_HW,
  F2_FORTIOS_LAB_CLASS_SIM,
  F2_FORTIOS_OPERATION_PREPARED,
  F2_FORTIOS_PRODUCT_PAIR,
  F2_FORTIOS_SIM_INVENTORY_GROUP,
  avaliarExecucaoF2Fortios,
  avaliarPrepF2Fortios,
  ehPlaybookHwF2FortiosHomologado,
  ehPlaybookSimuladorFortios,
  ehPrecheckReadyF2Fortios,
  operacaoF2FortiosDefinida,
  operacaoPermitidaF2Fortios,
  recusarMutacaoF2FortiosHw,
} from "@/lib/automacao/f2-fortios-prep.js";

describe("f2-fortios-prep", () => {
  it("gate, aliases e lab_class address_object", () => {
    expect(F2_FORTIOS_GATE_ID).toBe("SC-FTG-W");
    expect(F2_FORTIOS_ALIAS_WRITE).toBe("fortigate-lab-write");
    expect(F2_FORTIOS_LAB_CLASS_HW).toBe("lab_fortios_address_object");
    expect(F2_FORTIOS_LAB_CLASS_SIM).toBe("lab_fortios_address_object");
    expect(F2_FORTIOS_SIM_INVENTORY_GROUP).toBe("lab_fortios_address_object");
    expect(F2_FORTIOS_PRODUCT_PAIR.command_class).toBe("address_object");
    expect(F2_FORTIOS_ADDRESS_OBJECT_PREPARED).toBe(true);
    expect(F2_FORTIOS_OPERATION_PREPARED).toBe(true);
  });

  it("operacaoPermitidaF2Fortios só address_object", () => {
    expect(operacaoPermitidaF2Fortios("address_object")).toBe(true);
    expect(operacaoPermitidaF2Fortios("firewall_policy")).toBe(false);
    expect(operacaoPermitidaF2Fortios("nat")).toBe(false);
    expect(operacaoPermitidaF2Fortios("route")).toBe(false);
  });

  it("operação indefinida sem tipo; address_object PREPARED define sem alvo appliance", () => {
    expect(operacaoF2FortiosDefinida({ tipo: null, alvosDeclarados: [] })).toBe(
      false,
    );
    expect(
      operacaoF2FortiosDefinida({
        tipo: "firewall_policy",
        alvosDeclarados: [],
      }),
    ).toBe(false);
    expect(
      operacaoF2FortiosDefinida({
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [],
      }),
    ).toBe(true);
    expect(
      operacaoF2FortiosDefinida({
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      }),
    ).toBe(true);
  });

  it("veredito PENDING_OPERATION_DEFINITION com F1 ok e op Unknown", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: false,
      sessaoF2Ativa: false,
      operacao: { tipo: null, alvosDeclarados: [] },
    });
    expect(a.verdict).toBe("PENDING_OPERATION_DEFINITION");
    expect(a.mutacaoPermitida).toBe(false);
    expect(a.codigoFailClosed).toBe("f2_fortios_operacao_nao_definida");
  });

  it("veredito PENDING_WRITE_CREDENTIAL quando address_object PREPARED e WRITE ausente", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: false,
      sessaoF2Ativa: false,
      operacao: {
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      },
    });
    expect(a.verdict).toBe("PENDING_WRITE_CREDENTIAL");
    expect(a.operacaoDefinida).toBe(true);
    expect(a.mutacaoPermitida).toBe(false);
  });

  it("BLOCKED se command_class fora do catálogo F2 address", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: true,
      sessaoF2Ativa: false,
      operacao: {
        tipo: "firewall_policy",
        alvosDeclarados: ["x"],
      },
    });
    expect(a.verdict).toBe("BLOCKED");
    expect(a.codigoFailClosed).toBe("f2_fortios_operacao_nao_permitida");
  });

  it("PRECHECK_READY sem mutação quando prep completa", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: true,
      sessaoF2Ativa: false,
      operacao: {
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
      },
    });
    expect(a.verdict).toBe("PRECHECK_READY");
    expect(ehPrecheckReadyF2Fortios(a.verdict)).toBe(true);
    expect(a.mutacaoPermitida).toBe(false);
  });

  it("nunca READY_FOR_EXECUTION se operação ou alias desconhecidos", () => {
    const semOp = avaliarExecucaoF2Fortios({
      operacaoTipo: null,
      aliasWritePresente: false,
      sessaoF2Ativa: false,
    });
    expect(semOp.verdict).not.toBe(F2_FORTIOS_EXECUTION_VERDICT);
    expect(semOp.verdict).toBe("EXECUTION_BLOCKED");
    expect(semOp.execucaoPermitida).toBe(false);

    const semAlias = avaliarExecucaoF2Fortios({
      operacaoTipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
      aliasWritePresente: false,
      sessaoF2Ativa: true,
    });
    expect(semAlias.verdict).not.toBe(F2_FORTIOS_EXECUTION_VERDICT);
    expect(semAlias.execucaoPermitida).toBe(false);

    const prepVerde = avaliarExecucaoF2Fortios({
      operacaoTipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
      aliasWritePresente: true,
      sessaoF2Ativa: true,
    });
    // Módulo prep ainda bloqueia execução real.
    expect(prepVerde.verdict).toBe("EXECUTION_BLOCKED");
    expect(prepVerde.execucaoPermitida).toBe(false);
  });

  it("recusa mutação e playbook sim/HW", () => {
    expect(recusarMutacaoF2FortiosHw().ok).toBe(false);
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object")).toBe(
      false,
    );
    expect(ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw")).toBe(
      true,
    );
    expect(
      ehPlaybookHwF2FortiosHomologado("lab-fortios-address-object-hw-rollback"),
    ).toBe(true);
    expect(ehPlaybookSimuladorFortios("lab-fortios-address-object")).toBe(true);
    expect(ehPlaybookSimuladorFortios("lab-fortios-fw-policy")).toBe(true);
    expect(ehPlaybookSimuladorFortios("lab-fortios-address-object-hw")).toBe(
      false,
    );
  });

  it("BLOCKED quando F1 ou HI ausentes", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: false,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: true,
      sessaoF2Ativa: false,
      operacao: {
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [],
      },
    });
    expect(a.verdict).toBe("BLOCKED");
  });

  it("PENDING_SECURITY_DECISION se sessão F2 ativa no prep", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: true,
      sessaoF2Ativa: true,
      operacao: {
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [],
      },
    });
    expect(a.verdict).toBe("PENDING_SECURITY_DECISION");
    expect(a.codigoFailClosed).toBe("f2_fortios_sessao_inesperada");
  });

  it("BLOCKED por política explícita", () => {
    const a = avaliarPrepF2Fortios({
      f1RoPass: true,
      hostIdentityTlsConfirmada: true,
      aliasWritePresente: true,
      sessaoF2Ativa: false,
      bloqueadoPorPolitica: true,
      operacao: {
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [],
      },
    });
    expect(a.verdict).toBe("BLOCKED");
    expect(a.codigoFailClosed).toBe("f2_fortios_bloqueado_por_politica");
  });

  it("operacaoF2FortiosDefinida cobre null, name e tipos com alvo", () => {
    expect(operacaoF2FortiosDefinida(null)).toBe(false);
    expect(operacaoF2FortiosDefinida(undefined)).toBe(false);
    expect(
      operacaoF2FortiosDefinida({
        tipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
        alvosDeclarados: [],
        name: "netops-lab-x",
      }),
    ).toBe(true);
    expect(
      operacaoF2FortiosDefinida({
        tipo: "firewall_policy",
        alvosDeclarados: ["p1"],
      }),
    ).toBe(true);
    expect(
      operacaoF2FortiosDefinida({
        tipo: "firewall_policy",
        alvosDeclarados: [],
      }),
    ).toBe(false);
  });

  it("ehPlaybookSimuladorFortios e recusarMutacao cobrem bordas", () => {
    expect(ehPlaybookSimuladorFortios(null)).toBe(false);
    expect(ehPlaybookSimuladorFortios(undefined)).toBe(false);
    expect(ehPlaybookSimuladorFortios("lab-iosxe-vlan")).toBe(false);
    expect(recusarMutacaoF2FortiosHw("motivo_custom").codigo).toBe(
      "motivo_custom",
    );
    expect(ehPlaybookHwF2FortiosHomologado(null)).toBe(false);
  });
});
