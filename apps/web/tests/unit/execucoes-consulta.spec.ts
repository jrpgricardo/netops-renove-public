import { describe, expect, it } from "vitest";
import { lerConsultaExecucoes } from "../../lib/automacao/serialize.js";

const PLANO = "11111111-1111-4111-8111-111111111111";

describe("consulta de execuções por plano", () => {
  it("sem filtro mantém a paginação da lista global", () => {
    expect(lerConsultaExecucoes(new URL("http://local/api/automacao/execucoes?page=2")))
      .toEqual({ ok: true, page: 2 });
    expect(lerConsultaExecucoes(new URL("http://local/api/automacao/execucoes")))
      .toEqual({ ok: true, page: 1 });
  });

  it("recusa identificador inválido e papel fora da consulta", () => {
    expect(lerConsultaExecucoes(new URL("http://local/api/automacao/execucoes?plan_id=nao-uuid")).ok).toBe(false);
    expect(lerConsultaExecucoes(new URL(`http://local/api/automacao/execucoes?plan_id=${PLANO}&papel=compensacao`)).ok).toBe(false);
    expect(lerConsultaExecucoes(new URL("http://local/api/automacao/execucoes?papel=ida")).ok).toBe(false);
  });

  it("aceita o plano e a seleção da ida", () => {
    expect(lerConsultaExecucoes(new URL(`http://local/api/automacao/execucoes?plan_id=${PLANO}`)))
      .toEqual({ ok: true, page: 1, filtro: { planId: PLANO, somenteIda: false } });
    expect(lerConsultaExecucoes(new URL(`http://local/api/automacao/execucoes?plan_id=${PLANO}&papel=ida`)))
      .toEqual({ ok: true, page: 1, filtro: { planId: PLANO, somenteIda: true } });
  });
});
