import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { DomainError } from "../../lib/api/session.js";
import { getPlaybook, listPlaybooks, parseListPlaybooksQuery } from "../../lib/automacao/catalog.js";

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

function txFromHandler(
  handler: (strings: TemplateStringsArray, ...values: unknown[]) => unknown,
): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("catalog listPlaybooks (D-7-08)", () => {
  it("parseListPlaybooksQuery aceita filtros válidos", () => {
    const f = parseListPlaybooksQuery(
      new URL(
        "http://local/api/automacao/catalogo/playbooks?homologation_status=homologado&lab_only=true&platform=routeros&command_class=vlan&active=true",
      ),
    );
    expect(f).toEqual({
      homologation_status: "homologado",
      lab_only: true,
      platform: "routeros",
      command_class: "vlan",
      active: true,
    });
  });

  it("parseListPlaybooksQuery rejeita status inválido", () => {
    expect(() =>
      parseListPlaybooksQuery(
        new URL("http://local/api/automacao/catalogo/playbooks?homologation_status=xyz"),
      ),
    ).toThrow(DomainError);
  });

  it("parseListPlaybooksQuery rejeita lab_only e active fora de true/false", () => {
    const recusar = (url: string) => {
      try {
        parseListPlaybooksQuery(new URL(url));
        return null;
      } catch (err) {
        return err;
      }
    };
    expect(recusar("http://local/api/automacao/catalogo/playbooks?lab_only=sim")).toMatchObject({
      code: "requisicao_malformada",
      status: 400,
    });
    expect(recusar("http://local/api/automacao/catalogo/playbooks?active=1")).toMatchObject({
      code: "requisicao_malformada",
      status: 400,
    });
  });

  it("parseListPlaybooksQuery aceita false explícito", () => {
    expect(
      parseListPlaybooksQuery(
        new URL("http://local/api/automacao/catalogo/playbooks?lab_only=false&active=false"),
      ),
    ).toEqual({ lab_only: false, active: false });
  });

  it("listPlaybooks devolve itens do tx", async () => {
    const rows = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        slug: "lab-routeros-vlan",
        version: 1,
        command_class: "vlan",
        platforms: ["routeros"],
        homologation_status: "homologado",
        lab_only: true,
        active: true,
        estimated_risk: "medio",
        rollback_declared: true,
      },
    ];
    const tx = txFromHandler(() => rows);
    await expect(listPlaybooks(tx, { homologation_status: "homologado" })).resolves.toEqual({
      items: rows,
    });
  });

  it("getPlaybook devolve a linha ou playbook_nao_catalogado", async () => {
    const row = {
      id: "11111111-1111-4111-8111-111111111111",
      slug: "lab-routeros-vlan",
      name: "Lab",
      purpose: "",
      playbook_type: "vlan",
      platforms: ["routeros"],
      risk: "medio",
      parameter_schema: {},
      rollback_declared: true,
      rollback_conditions: null,
      active: true,
      version: 1,
    };
    const tx = txFromHandler(() => [row]);
    await expect(getPlaybook(tx, row.id)).resolves.toEqual(row);
    const vazio = txFromHandler(() => []);
    await expect(getPlaybook(vazio, row.id)).rejects.toMatchObject({
      status: 404,
      code: "playbook_nao_catalogado",
    });
  });
});
