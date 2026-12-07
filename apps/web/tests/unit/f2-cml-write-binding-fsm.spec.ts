import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  decidirBindCml,
  simularCicloCml,
  type SessaoBindCml,
} from "../../lib/automacao/f2-cml-write-binding-fsm.js";

const AGORA = new Date("2026-09-28T12:00:00Z");
const DEVICE = "d-cml";

function sessao(parcial: Partial<SessaoBindCml> = {}): SessaoBindCml {
  return {
    status: "ativa",
    starts_at: new Date(AGORA.getTime() - 60_000),
    ends_at: new Date(AGORA.getTime() + 3_600_000),
    device_id: DEVICE,
    binding_state: "nenhum",
    binding_correlation_id: null,
    execute_binding_consumed: false,
    rollback_binding_consumed: false,
    ...parcial,
  };
}

describe("decidirBindCml", () => {
  const base = {
    agora: AGORA,
    deviceId: DEVICE,
    correlationId: "corr-1",
    purpose: "execute" as const,
    alias: "ro" as const,
    sessao: sessao(),
  };

  it("autoriza RO com sessão válida", () => {
    expect(decidirBindCml(base)).toEqual({ ok: true });
  });

  it.each([
    ["write persistente", { alias: "write" as const }, "cml_write_persistente_proibido"],
    ["sem sessão", { sessao: null }, "f2_cml_iosxe_sessao_obrigatoria"],
    ["correlation vazia", { correlationId: "" }, "cml_write_correlation_obrigatoria"],
    ["device divergente", { sessao: sessao({ device_id: "outro" }) }, "cml_write_device_divergente"],
    ["revogada", { sessao: sessao({ status: "revogada" }) }, "cml_sessao_revogada"],
    [
      "expirada",
      { sessao: sessao({ ends_at: new Date(AGORA.getTime() - 1000) }) },
      "f2_cml_iosxe_sessao_expirada",
    ],
    [
      "em curso mesma correlation",
      { sessao: sessao({ binding_state: "write_temporario", binding_correlation_id: "corr-1" }) },
      "cml_write_ja_em_curso",
    ],
    [
      "em curso correlation diferente",
      { sessao: sessao({ binding_state: "write_temporario", binding_correlation_id: "outra" }) },
      "cml_write_correlation_divergente",
    ],
    [
      "segunda execução",
      { sessao: sessao({ execute_binding_consumed: true, binding_state: "ro_restaurada" }) },
      "cml_write_transicao_ja_consumida",
    ],
    [
      "rollback sem execução",
      { purpose: "rollback" as const },
      "cml_rollback_sem_execucao",
    ],
    [
      "inconsistente",
      { sessao: sessao({ binding_state: "inconsistente_bloqueado" }) },
      "cml_write_inconsistente_bloqueado",
    ],
    ["alias ausente", { alias: "ausente" as const }, "device_sem_credencial"],
    ["alias estranho", { alias: "outro" as const }, "device_credencial_nao_e_ro"],
  ] as const)("%s → %s", (_nome, patch, code) => {
    const r = decidirBindCml({ ...base, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe(code);
  });
});

describe("simularCicloCml", () => {
  const deviceId = DEVICE;

  it("ciclo RO→WRITE→RO confirma cleanup e não deixa WRITE", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "revogar" },
    ]);
    expect(mundo.passou).toBe(true);
    expect(mundo.alias).toBe("ro");
    expect(mundo.estado).toBe("cleanup_confirmado");
    expect(mundo.codigo).toBeNull();
  });

  it("execução que falha seguida de rollback ok não é PASS", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: false },
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.alias).toBe("ro");
    expect(mundo.estado).toBe("ro_restaurada");
  });

  it("execução que falha não gasta o rollback", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: false },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.codigo).toBe("cml_rollback_sem_execucao");
    expect(mundo.sessao?.execute_binding_consumed).toBe(false);
    expect(mundo.sessao?.rollback_binding_consumed).toBe(false);
  });

  it("restore sem execução ok não é PASS", () => {
    const expirada = simularCicloCml([
      { tipo: "abrir_sessao", deviceId, expirada: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(expirada.passou).toBe(false);
    expect(expirada.sessao?.execute_binding_consumed).toBe(false);

    const revogada = simularCicloCml([
      { tipo: "abrir_sessao", deviceId, revogada: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(revogada.passou).toBe(false);
    expect(revogada.alias).toBe("ro");

    const rollbackSemIda = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(rollbackSemIda.passou).toBe(false);
    expect(rollbackSemIda.alias).toBe("ro");
    expect(rollbackSemIda.estado).toBe("ro_restaurada");
  });

  it("rollback HW ainda no WRITE da ida não é PASS", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.alias).toBe("ro");
    expect(mundo.sessao?.rollback_binding_consumed).toBe(false);
    expect(mundo.sessao?.execute_binding_consumed).toBe(true);
  });

  it("rollback HW depois do bind de rollback pode passar", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(true);
    expect(mundo.alias).toBe("ro");
    expect(mundo.sessao?.rollback_binding_consumed).toBe(true);
  });

  it("executar depois do rollback HW não apaga o consumo nem fica PASS", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
      { tipo: "rollback_hw", ok: true },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.sessao?.rollback_binding_consumed).toBe(true);
    expect(mundo.sessao?.binding_state).toBe("ro_restaurada");

    const deNovo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
      { tipo: "rollback_hw", ok: true },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb2", deviceId, agora: AGORA },
    ]);
    expect(deNovo.passou).toBe(false);
    expect(deNovo.codigo).toBe("cml_write_transicao_ja_consumida");
  });

  it("segundo rollback HW não apaga em_rollback nem reabre o bind", () => {
    const ateOPrimeiro = [
      { tipo: "abrir_sessao" as const, deviceId },
      { tipo: "bind" as const, purpose: "execute" as const, correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar" as const, ok: true },
      { tipo: "restaurar" as const, ok: true },
      { tipo: "bind" as const, purpose: "rollback" as const, correlationId: "corr-rb", deviceId, agora: AGORA },
      { tipo: "rollback_hw" as const, ok: true },
    ];
    for (const ok of [true, false]) {
      const mundo = simularCicloCml([
        ...ateOPrimeiro,
        { tipo: "rollback_hw", ok },
        { tipo: "restaurar", ok: true },
      ]);
      expect(mundo.passou).toBe(false);
      expect(mundo.sessao?.rollback_binding_consumed).toBe(true);
      expect(mundo.sessao?.binding_state).toBe("ro_restaurada");
    }
    const deNovo = simularCicloCml([
      ...ateOPrimeiro,
      { tipo: "rollback_hw", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb2", deviceId, agora: AGORA },
    ]);
    expect(deNovo.passou).toBe(false);
    expect(deNovo.codigo).toBe("cml_write_transicao_ja_consumida");
  });

  it("execução que falha não é PASS e restaura RO", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: false },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.alias).toBe("ro");
    expect(mundo.estado).toBe("ro_restaurada");
  });

  it("restore que falha bloqueia e mantém o código fail-closed", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: false },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.alias).toBe("write");
    expect(mundo.estado).toBe("inconsistente_bloqueado");
    expect(mundo.codigo).toBe("cml_write_inconsistente_bloqueado");
  });

  it("segunda sessão, WRITE persistente, expirada e segundo execute são recusados", () => {
    expect(
      simularCicloCml([
        { tipo: "abrir_sessao", deviceId },
        { tipo: "segunda_sessao" },
      ]).codigo,
    ).toBe("cml_sessao_ativa_existente");
    expect(
      simularCicloCml([
        { tipo: "abrir_sessao", deviceId },
        { tipo: "postura", alias: "write" },
        { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      ]).codigo,
    ).toBe("cml_write_persistente_proibido");
    expect(
      simularCicloCml([
        { tipo: "abrir_sessao", deviceId, expirada: true },
        { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      ]).codigo,
    ).toBe("f2_cml_iosxe_sessao_expirada");
    const segundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "execute", correlationId: "corr-2", deviceId, agora: AGORA },
    ]);
    expect(segundo.codigo).toBe("cml_write_transicao_ja_consumida");
    expect(segundo.passou).toBe(false);
  });

  it("aborto depois de um restore ok não permanece PASS", () => {
    const base = [
      { tipo: "abrir_sessao" as const, deviceId },
      { tipo: "bind" as const, purpose: "execute" as const, correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar" as const, ok: true },
      { tipo: "restaurar" as const, ok: true },
    ];
    const segunda = simularCicloCml([...base, { tipo: "segunda_sessao" }]);
    expect(segunda.codigo).toBe("cml_sessao_ativa_existente");
    expect(segunda.estado).toBe("abortado_recuperavel");
    expect(segunda.passou).toBe(false);

    const rollbackSemWrite = simularCicloCml([...base, { tipo: "rollback_hw", ok: true }]);
    expect(rollbackSemWrite.codigo).toBe("cml_write_persistente_proibido");
    expect(rollbackSemWrite.alias).toBe("ro");
    expect(rollbackSemWrite.passou).toBe(false);

    const precheck = simularCicloCml([...base, { tipo: "precheck_gravar" }]);
    expect(precheck.codigo).toBe("cml_precheck_nao_grava_write");
    expect(precheck.passou).toBe(false);
  });

  it("bind de rollback depois do restore não fica PASS com WRITE aberto", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
    ]);
    expect(mundo.alias).toBe("write");
    expect(mundo.estado).toBe("write_temporario");
    expect(mundo.passou).toBe(false);
  });

  it("restore do bind de rollback sem o trabalho não fica PASS", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.alias).toBe("ro");
    expect(mundo.passou).toBe(false);
    expect(mundo.sessao?.rollback_binding_consumed).toBe(false);
  });

  it("sessão expirada ou revogada depois do ciclo ok não permanece PASS", () => {
    const base = [
      { tipo: "abrir_sessao" as const, deviceId },
      { tipo: "bind" as const, purpose: "execute" as const, correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar" as const, ok: true },
      { tipo: "restaurar" as const, ok: true },
      { tipo: "revogar" as const },
    ];
    const expirada = simularCicloCml([...base, { tipo: "abrir_sessao", deviceId, expirada: true }]);
    expect(expirada.estado).toBe("abortado_recuperavel");
    expect(expirada.passou).toBe(false);
    const revogada = simularCicloCml([...base, { tipo: "abrir_sessao", deviceId, revogada: true }]);
    expect(revogada.estado).toBe("abortado_recuperavel");
    expect(revogada.passou).toBe(false);
  });

  it("sessão válida depois do ciclo revogado não herda PASS", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "revogar" },
      { tipo: "abrir_sessao", deviceId },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.estado).toBe("sessao_valida");
    expect(mundo.alias).toBe("ro");
    expect(mundo.sessao?.binding_state).toBe("nenhum");
    expect(mundo.sessao?.execute_binding_consumed).toBe(false);
  });

  it("restore da sessão nova não herda a execução da sessão revogada", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "executar", ok: true },
      { tipo: "restaurar", ok: true },
      { tipo: "revogar" },
      { tipo: "abrir_sessao", deviceId },
      { tipo: "restaurar", ok: true },
    ]);
    expect(mundo.passou).toBe(false);
    expect(mundo.sessao?.execute_binding_consumed).toBe(false);
    expect(mundo.sessao?.binding_state).toBe("nenhum");
  });

  it("pré-check que tenta gravar WRITE aborta sem mutar o alias", () => {
    const mundo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "precheck_gravar" },
    ]);
    expect(mundo.codigo).toBe("cml_precheck_nao_grava_write");
    expect(mundo.alias).toBe("ro");
  });

  it("rollback só depois do restore da ida, e revogação com WRITE pendente falha", () => {
    const cedo = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "rollback", correlationId: "corr-rb", deviceId, agora: AGORA },
    ]);
    expect(cedo.codigo).toBe("cml_rollback_sem_execucao");
    const pendente = simularCicloCml([
      { tipo: "abrir_sessao", deviceId },
      { tipo: "bind", purpose: "execute", correlationId: "corr-1", deviceId, agora: AGORA },
      { tipo: "revogar" },
    ]);
    expect(pendente.codigo).toBe("cml_cleanup_pendente");
    expect(pendente.alias).toBe("write");
  });
});

describe("pré-check CML não grava binding", () => {
  it("o fonte não chama bind nem update de credential", () => {
    const src = readFileSync(
      join(import.meta.dirname, "../../lib/automacao/precheck.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/bindWrite|withF2CmlIosxeWriteBinding|apontarCredencial/);
    expect(src).toMatch(/cml_write_persistente_proibido/);
    expect(src).toMatch(/cmlWriteTemporarioAutorizado/);
  });

  it("migration 0055 limita uma sessão ativa por device", () => {
    const sql = readFileSync(
      join(import.meta.dirname, "../../../../db/migrations/0055_f2_cml_write_binding_state.sql"),
      "utf8",
    );
    expect(sql).toMatch(/one_active_device/);
    expect(sql).toMatch(/write_temporario/);
    expect(sql).toMatch(/inconsistente_bloqueado/);
    expect(sql).not.toMatch(/GRANT DELETE/i);
  });
});
