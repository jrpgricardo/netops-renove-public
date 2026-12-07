import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import {
  buildPreview,
  generateMockPlan,
  generatePlan,
  hashPreview,
} from "../../lib/automacao/pipeline.js";

const device = {
  id: "device-1",
  name: "router-1",
  management_address: "192.0.2.10",
  validation_state: "validated",
  archived_at: null,
  platform_id: "cisco_ios_xe" as string | null,
};

describe("pipeline de automação", () => {
  it("gera impacto e preview sem executar alteração", () => {
    const result = generateMockPlan("reiniciar a interface uplink", device);

    expect(result.plan.parameters).toEqual({});
    expect(result.impact).toMatchObject({
      target: "router-1",
      execution: "não executado",
      conflict_count: 0,
    });
    expect(result.preview).toEqual([
      { op: "context", description: "Alvo operacional: router-1" },
      { op: "add", description: "Propor: reiniciar a interface uplink" },
      {
        op: "context",
        description:
          "Impacto estimado: Alteração proposta somente para revisão humana; nenhuma escrita será executada.",
      },
    ]);
    expect(result.previewHash).toBe(hashPreview(result.preview));
  });

  it("classifica warning quando o alvo não tem endereço de gerenciamento", () => {
    const result = generateMockPlan("verificar conectividade", {
      ...device,
      management_address: null,
    });

    expect(result.conflicts).toEqual([
      {
        device_id: "device-1",
        severity: "warning",
        description: "O dispositivo não possui endereço de gerenciamento confirmado.",
      },
    ]);
    expect(result.plan.estimated_risk).toBe("medium");
  });

  it("classifica erro para segredo e para dispositivo arquivado", () => {
    const result = generateMockPlan("configurar password temporária", {
      ...device,
      archived_at: new Date("2026-01-01T00:00:00.000Z"),
    });

    expect(result.conflicts.map((conflict) => conflict.severity)).toEqual(["error", "error"]);
    expect(result.conflicts.map((conflict) => conflict.description)).toEqual([
      "A intenção menciona material sensível; remova valores de segredo e reenvie.",
      "O dispositivo alvo está arquivado e não aceita proposta operacional.",
    ]);
  });

  it("eleva risco quando a validação do dispositivo falhou ou está inacessível", () => {
    expect(generateMockPlan("coletar estado", { ...device, validation_state: "failed" }).plan.estimated_risk).toBe(
      "high",
    );
    expect(
      generateMockPlan("coletar estado", { ...device, validation_state: "unreachable" }).plan.estimated_risk,
    ).toBe("high");
  });

  it("mantém preview limitado ao plano estruturado, sem configuração bruta", () => {
    const preview = buildPreview({
      target: "router-1",
      action: "Propor: atualizar descrição",
      parameters: {
        interface: "uplink",
      },
      impact_summary: "Somente revisão humana",
      estimated_risk: "low",
    });

    expect(preview.every((line) => !("parameters" in line))).toBe(true);
    expect(JSON.stringify(preview)).not.toMatch(/password|secret|token|credential|private[_ -]?key/i);
  });

  it("generatePlan retorna null sem dispositivo e delega ao mock quando existe", async () => {
    type TxMock = postgres.TransactionSql;
    const tx = Object.assign(
      (strings: TemplateStringsArray) => {
        const query = strings.join(" ");
        if (query.includes("from device")) return [device];
        return [];
      },
      {},
    ) as unknown as TxMock;

    const result = await generatePlan(tx, "device-1", "reiniciar uplink");
    if (!result) throw new Error("esperava resultado do pipeline");
    expect(result.plan.target).toBe("router-1");
    expect(result.previewHash).toBe(hashPreview(result.preview));

    const emptyTx = Object.assign(
      (strings: TemplateStringsArray) => {
        const query = strings.join(" ");
        if (query.includes("from device")) return [];
        return [];
      },
      {},
    ) as unknown as TxMock;

    await expect(generatePlan(emptyTx, "missing", "reiniciar uplink")).resolves.toBeNull();
  });

  it("intenção CML com dois vlan_id vira conflito bloqueante, sem o primeiro ID", () => {
    const result = generateMockPlan("criar vlan 3100 e vlan 3101", {
      ...device,
      platform_id: "ios-xe",
    });
    expect(result.plan.parameters.vlan_id).toBeUndefined();
    expect(result.conflicts).toEqual([
      expect.objectContaining({
        severity: "error",
        codigo: "parametro_invalido_lab_cml_iosxe_vlan",
      }),
    ]);
  });
});
