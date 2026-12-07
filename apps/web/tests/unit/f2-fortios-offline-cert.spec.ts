import { describe, expect, it } from "vitest";
import {
  avaliarConvergenciaAddressF2Fortios,
  classificarMutacaoAddressF2Fortios,
} from "@/lib/automacao/f2-fortios-address-convergence.js";
import { avaliarCleanupF2Fortios } from "@/lib/automacao/f2-fortios-cleanup-precheck.js";
import { certificarCicloOfflineF2Fortios } from "@/lib/automacao/f2-fortios-offline-cert.js";

const NOME = "netops-lab-ao-f2-cert";
const CORR = "corr-lab-f2-001";
const MARKER = `netops-f2:${CORR}`;

const limpo = avaliarCleanupF2Fortios({
  sessionActiveCount: 0,
  writeDevicesBound: 0,
  nftTagCount82: 0,
  nftTagCount81: 0,
  deviceInstallationAllowlistLen: 0,
  interrupted: false,
});

const presente = avaliarConvergenciaAddressF2Fortios({
  phase: "post_create",
  httpStatus: 200,
  results: [{ name: NOME, comment: MARKER, subnet: "203.0.113.50 255.255.255.255" }],
  expectedName: NOME,
  ownershipMarker: MARKER,
});

const ausente = avaliarConvergenciaAddressF2Fortios({
  phase: "post_rollback",
  httpStatus: 404,
  results: [],
  expectedName: NOME,
  ownershipMarker: MARKER,
});

const createOk = classificarMutacaoAddressF2Fortios({
  httpStatus: 200,
  body: { applied: true },
});

const deleteOk = classificarMutacaoAddressF2Fortios({
  httpStatus: 200,
  body: { deleted: true, applied: true },
});

function ciclo(parcial: Partial<Parameters<typeof certificarCicloOfflineF2Fortios>[0]> = {}) {
  return certificarCicloOfflineF2Fortios({
    fonte: "simulador",
    objectName: NOME,
    correlationId: CORR,
    sessionExpired: false,
    create: createOk,
    postCreate: presente,
    rollback: deleteOk,
    postRollback: ausente,
    cleanup: limpo,
    ...parcial,
  });
}

describe("certificação offline F2 Forti Address Object", () => {
  it("PASS só com create, presente, rollback e ausente e cleanup zerado", () => {
    expect(ciclo()).toEqual({
      verdict: "F2_PASS",
      codigo: "ciclo_offline_certificado",
      motivos: [],
    });
  });

  it("create com kind absent não é F2_PASS", () => {
    const create = classificarMutacaoAddressF2Fortios({
      httpStatus: 200,
      body: { absent: true },
    });
    expect(create).toMatchObject({ ok: true, kind: "absent" });
    expect(ciclo({ create }).verdict).toBe("F2_ABORTED");
    expect(ciclo({ create }).codigo).toBe("create_nao_convergiu");
  });

  it("DELETE 500 com RO ausente ainda é PASS e registra a causa factual", () => {
    const rollback = classificarMutacaoAddressF2Fortios({
      httpStatus: 500,
      body: { detail: "delete_erro_pos_condicao_ausente" },
    });
    expect(rollback).toMatchObject({ ok: false, kind: "server_error" });
    expect(ciclo({ rollback })).toEqual({
      verdict: "F2_PASS",
      codigo: "ciclo_offline_certificado",
      motivos: ["delete_http_erro_pos_condicao_ausente"],
    });
  });

  it("matriz fail-closed: uma invariante quebrada impede PASS", () => {
    const casos: Array<[string, Parameters<typeof ciclo>[0]]> = [
      ["fonte", { fonte: "appliance" }],
      ["prefixo", { objectName: "addr-lab-1" }],
      ["correlacao", { correlationId: "" }],
      ["sessao", { sessionExpired: true }],
      [
        "create",
        {
          create: classificarMutacaoAddressF2Fortios({ httpStatus: 200, body: null }),
        },
      ],
      [
        "post_create_prefixo",
        {
          postCreate: avaliarConvergenciaAddressF2Fortios({
            phase: "post_create",
            httpStatus: 200,
            results: [{ name: NOME, comment: `${MARKER}-EXTRA` }],
            expectedName: NOME,
            ownershipMarker: MARKER,
          }),
        },
      ],
      [
        "rollback_ro",
        {
          postRollback: avaliarConvergenciaAddressF2Fortios({
            phase: "post_rollback",
            httpStatus: 200,
            results: [{ name: NOME, comment: MARKER }],
            expectedName: NOME,
            ownershipMarker: MARKER,
          }),
        },
      ],
      [
        "cleanup",
        {
          cleanup: avaliarCleanupF2Fortios({
            sessionActiveCount: 1,
            writeDevicesBound: 0,
            nftTagCount82: 0,
            nftTagCount81: 0,
            deviceInstallationAllowlistLen: 0,
            interrupted: false,
          }),
        },
      ],
    ];

    for (const [nome, parcial] of casos) {
      const r = ciclo(parcial);
      expect(r.verdict, nome).toBe("F2_ABORTED");
      expect(r.verdict, nome).not.toBe("F2_PASS");
    }
  });
});
