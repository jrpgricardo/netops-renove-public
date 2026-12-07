import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyCmlIosxeVlanRollbackOutcome } from "@/lib/automacao/cml-iosxe-vlan-rollback-outcome.js";

const ROLLBACK_YML = join(
  import.meta.dirname,
  "../../../../deploy/compose/awx-lab/playbooks/rollback_cml_iosxe_vlan.yml",
);

describe("classifyCmlIosxeVlanRollbackOutcome (T1391)", () => {
  it("rc≠0 + VLAN ausente + sem erro operacional = sucesso controlado", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 2,
      remocaoOutput: "configure terminal\nno vlan 3101\nend\n",
      posCheckRc: 0,
      posCheckOutput: "VLAN id 3101 not found in current VLAN database",
    });
    expect(r).toEqual({ ok: true, reason: "vlan_ausente_pos_check" });
  });

  it("rc≠0 + erro SSH na remoção = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 2,
      remocaoOutput: "Permission denied, please try again.",
      posCheckRc: 0,
      posCheckOutput: "VLAN id 3101 not found in current VLAN database",
    });
    expect(r).toEqual({ ok: false, reason: "erro_transporte_remocao" });
  });

  it("rc=255 (cliente SSH) = falha de transporte", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 255,
      remocaoOutput: "",
      posCheckRc: 0,
      posCheckOutput: "",
    });
    expect(r).toEqual({ ok: false, reason: "erro_transporte_remocao" });
  });

  it("VLAN presente após rollback = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "configure terminal\nno vlan 3101\nend\n",
      posCheckRc: 0,
      posCheckOutput: "VLAN Name Status Ports\n3101 f2lab3101 active",
    });
    expect(r).toEqual({ ok: false, reason: "vlan_ainda_presente" });
  });

  it("frase de ausência junto com tabela VLAN ainda presente = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "configure terminal\nno vlan 3101\nend\n",
      posCheckRc: 0,
      posCheckOutput:
        "VLAN Name Status Ports\n3101 f2lab3101 active\nVLAN id 3101 not found in current VLAN database",
    });
    expect(r).toEqual({ ok: false, reason: "vlan_ainda_presente" });
  });

  it("frase de ausência com id residual ou status suspend não é sucesso", () => {
    const idResidual = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "",
      posCheckRc: 0,
      posCheckOutput: "VLAN id 3101 not found in current VLAN database\n3101",
    });
    expect(idResidual).toEqual({ ok: false, reason: "vlan_ainda_presente" });

    const suspend = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "",
      posCheckRc: 0,
      posCheckOutput:
        "VLAN id 3101 not found in current VLAN database\nVLAN Name Status    Ports\n3101 lab suspend",
    });
    expect(suspend).toEqual({ ok: false, reason: "vlan_ainda_presente" });
  });

  it("id residual de 1 a 3 dígitos depois da frase de ausência não é sucesso", () => {
    for (const id of ["1", "100", "999"]) {
      const r = classifyCmlIosxeVlanRollbackOutcome({
        remocaoRc: 0,
        remocaoOutput: "",
        posCheckRc: 0,
        posCheckOutput: `VLAN id 3101 not found in current VLAN database\n${id}`,
      });
      expect(r).toEqual({ ok: false, reason: "vlan_ainda_presente" });
    }
  });

  it("id colado à palavra vlan depois da frase de ausência não é sucesso", () => {
    for (const resto of ["Vlan100", "100vlan", "Vlan1"]) {
      const r = classifyCmlIosxeVlanRollbackOutcome({
        remocaoRc: 0,
        remocaoOutput: "",
        posCheckRc: 0,
        posCheckOutput: `VLAN id 3101 not found in current VLAN database\n${resto}`,
      });
      expect(r).toEqual({ ok: false, reason: "vlan_ainda_presente" });
    }
  });

  it("id de 1 a 3 dígitos colado a outra palavra não é sucesso", () => {
    for (const resto of ["lab100", "100lab", "f2lab100"]) {
      const r = classifyCmlIosxeVlanRollbackOutcome({
        remocaoRc: 0,
        remocaoOutput: "",
        posCheckRc: 0,
        posCheckOutput: `VLAN id 3101 not found in current VLAN database\n${resto}`,
      });
      expect(r).toEqual({ ok: false, reason: "vlan_ainda_presente" });
    }
  });

  it("saída CLI inválida na remoção = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "% Invalid input detected at '^' marker.",
      posCheckRc: 0,
      posCheckOutput: "VLAN id 3101 not found in current VLAN database",
    });
    expect(r).toEqual({ ok: false, reason: "erro_cli_remocao" });
  });

  it("pós-check vazio = falha indisponível", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 2,
      remocaoOutput: "",
      posCheckRc: 2,
      posCheckOutput: "   ",
    });
    expect(r).toEqual({ ok: false, reason: "pos_check_indisponivel" });
  });

  it("frase de VLAN ausente com erro de CLI no pós-check = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "",
      posCheckRc: 1,
      posCheckOutput: "% invalid input\nnot found in current vlan database",
    });
    expect(r).toEqual({ ok: false, reason: "erro_cli_pos_check" });
  });

  it("erro SSH no pós-check = falha", () => {
    const r = classifyCmlIosxeVlanRollbackOutcome({
      remocaoRc: 0,
      remocaoOutput: "end",
      posCheckRc: 255,
      posCheckOutput: "Connection timed out",
    });
    expect(r).toEqual({ ok: false, reason: "erro_transporte_pos_check" });
  });
});

describe("rollback_cml_iosxe_vlan.yml (T1391 semântica)", () => {
  const yml = readFileSync(ROLLBACK_YML, "utf8");

  it("não falha só por remocao.rc != 0", () => {
    expect(yml).not.toMatch(
      /Falhar se CLI recusou a remoção[\s\S]{0,200}when:\s*remocao\.rc/,
    );
    expect(yml).toMatch(/classify_cml_iosxe_vlan_rollback|vlan_ausente_pos_check|T1391/);
  });

  it("exige pós-condição factual e no_log em mutação/credencial", () => {
    expect(yml).toMatch(/not found in current VLAN database|not found in current vlan database/);
    expect(yml).toMatch(/no_log:\s*true/);
    expect(yml).toMatch(/Confirmar VLAN ausente|vlan_ausente|rollback_nao_convergiu/);
    expect(yml).toMatch(/iosxe_pos_out|T1391/);
  });

  it("preserva ssh -tt multilinha (sem one-liner ;)", () => {
    expect(yml).toMatch(/ssh -tt/);
    expect(yml).not.toMatch(/configure terminal;.*no vlan/);
  });
});
