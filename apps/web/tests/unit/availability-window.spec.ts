import { describe, it, expect } from "vitest";
import {
  dentroDaJanela, calcularDisponibilidade, orcamentoRestante,
  JANELA_8X5, JANELA_24X7, type Janela,
} from "@/lib/observability/availability.js";

/**
 * T157 · Janela operacional (FR-038, FR-041, SC-012, ADR-0012).
 *
 * O caso que este arquivo existe para fixar: **99,9% em 8x5 são cerca de 13
 * minutos por trimestre; em 24x7, cerca de 2**. O mesmo número, uma exigência
 * seis vezes menor. Quem trocar a janela não está mexendo num parâmetro — e
 * isso não pode ser descoberto na primeira violação.
 */
const SP: Janela = { ...JANELA_8X5, fuso: "America/Sao_Paulo" };

/**
 * 2026-09-02 é uma QUARTA-feira em São Paulo; 05 é sábado e 06 é domingo.
 * Conferido com `Intl` em vez de deduzido — errar o dia da semana faria o teste
 * afirmar o contrário do que pretende, e com a confiança de um verde.
 */
const emSP = (dia: number, hora: number, minuto = 0) =>
  new Date(Date.UTC(2026, 8, dia, hora + 3, minuto)); // BRT = UTC-3

describe("janela operacional 8x5", () => {
  it("quarta às 10h está dentro", () => {
    expect(dentroDaJanela(emSP(2, 10), SP)).toBe(true);
  });

  it("quarta às 07:59 está fora; às 08:00 está dentro", () => {
    expect(dentroDaJanela(emSP(2, 7, 59), SP)).toBe(false);
    expect(dentroDaJanela(emSP(2, 8, 0), SP)).toBe(true);
  });

  it("às 18:00 já está fora — o fim é exclusivo", () => {
    expect(dentroDaJanela(emSP(2, 17, 59), SP)).toBe(true);
    expect(dentroDaJanela(emSP(2, 18, 0), SP)).toBe(false);
  });

  it("sábado e domingo estão fora", () => {
    expect(dentroDaJanela(emSP(4, 10), SP)).toBe(true);  // sexta
    expect(dentroDaJanela(emSP(5, 10), SP)).toBe(false); // sábado
    expect(dentroDaJanela(emSP(6, 10), SP)).toBe(false); // domingo
  });

  it("a janela é PARÂMETRO: 24x7 cobre o tempo inteiro", () => {
    const sempre: Janela = { ...JANELA_24X7, fuso: "America/Sao_Paulo" };
    expect(dentroDaJanela(emSP(5, 3), sempre)).toBe(true);   // sábado de madrugada
    expect(dentroDaJanela(emSP(6, 23), sempre)).toBe(true);  // domingo à noite
  });

  it("o fuso é da ORGANIZAÇÃO, não do host", () => {
    // 12:00 UTC é 09:00 em São Paulo (dentro) e 04:00 em Los Angeles (fora).
    const instante = new Date(Date.UTC(2026, 8, 2, 12, 0));
    expect(dentroDaJanela(instante, SP)).toBe(true);
    expect(dentroDaJanela(instante, { ...JANELA_8X5, fuso: "America/Los_Angeles" })).toBe(false);
  });

  it("IANA resolve horário de verão sozinho", () => {
    // Nova York em janeiro (EST, UTC-5) e em julho (EDT, UTC-4): 13:00 UTC é
    // 08:00 num e 09:00 no outro. Um deslocamento fixo erraria metade do ano.
    const NY: Janela = { ...JANELA_8X5, fuso: "America/New_York" };
    expect(dentroDaJanela(new Date(Date.UTC(2026, 0, 7, 13, 0)), NY)).toBe(true);
    expect(dentroDaJanela(new Date(Date.UTC(2026, 6, 8, 12, 30)), NY)).toBe(true);
    expect(dentroDaJanela(new Date(Date.UTC(2026, 0, 7, 12, 30)), NY)).toBe(false);
  });
});

describe("cálculo de disponibilidade", () => {
  const periodo = { de: emSP(2, 8), ate: emSP(2, 18) }; // uma quarta inteira de janela

  it("sem quedas, 100%", () => {
    const d = calcularDisponibilidade(periodo, SP, []);
    expect(d.percentual).toBe(100);
    expect(d.segundosDeJanela).toBe(10 * 3600);
  });

  it("uma queda de 6 minutos na janela derruba o percentual", () => {
    const d = calcularDisponibilidade(periodo, SP, [{ de: emSP(2, 10), ate: emSP(2, 10, 6) }]);
    expect(d.segundosIndisponivel).toBe(360);
    expect(d.percentual).toBe(99);
  });

  it("queda FORA da janela não conta para a meta — mas aparece", () => {
    const noturno = { de: emSP(2, 0), ate: emSP(3, 0) };
    const d = calcularDisponibilidade(noturno, SP, [{ de: emSP(2, 3), ate: emSP(2, 4) }]);
    // Uma trilha que cai toda madrugada e volta às 8h atinge 100% na janela e
    // está claramente quebrada. O histórico precisa dizer isso.
    expect(d.percentual).toBe(100);
    expect(d.segundosForaDaJanela).toBe(3600);
  });

  it("manutenção declarada ANTES é excluída", () => {
    const d = calcularDisponibilidade(
      periodo, SP,
      [{ de: emSP(2, 10), ate: emSP(2, 11) }],
      [{
        de: emSP(2, 10), ate: emSP(2, 11),
        declaradaEm: emSP(1, 9), responsavel: "operacao",
      }],
    );
    expect(d.percentual).toBe(100);
    expect(d.segundosEmManutencao).toBe(3600);
  });

  it("manutenção declarada DEPOIS não exclui nada", () => {
    const d = calcularDisponibilidade(
      periodo, SP,
      [{ de: emSP(2, 10), ate: emSP(2, 11) }],
      [{
        de: emSP(2, 10), ate: emSP(2, 11),
        // Declarada quando a queda já tinha começado.
        declaradaEm: emSP(2, 10, 30), responsavel: "operacao",
      }],
    );
    // Excluída retroativamente, vira desculpa — e uma métrica que se ajusta
    // depois do fato não mede nada.
    expect(d.percentual).toBeLessThan(100);
    expect(d.segundosEmManutencao).toBe(0);
  });

  it("a janela vigente vai JUNTO do resultado", () => {
    const d = calcularDisponibilidade(periodo, SP, []);
    // Métricas guardam a janela e o fuso da medição: uma mudança futura não
    // reinterpreta o que já foi medido.
    expect(d.janela).toEqual(SP);
  });

  it("o orçamento de erro reflete a diferença entre 8x5 e 24x7", () => {
    // O ponto dos 13 versus 2 minutos, em miniatura: no MESMO período de uma
    // semana, a janela 8x5 tem 50 h e a 24x7 tem 168 h. Para a mesma meta de
    // 99,9%, o orçamento em segundos é proporcional ao denominador — e a
    // exigência efetiva sobre o serviço é muito maior em 24x7, porque as horas
    // fora da janela passam a contar.
    // Terça a terça: sete dias corridos, cinco deles úteis.
    const semana = { de: emSP(1, 0), ate: emSP(8, 0) };
    const oitoPorCinco = calcularDisponibilidade(semana, SP, []);
    const vinteQuatro = calcularDisponibilidade(
      semana, { ...JANELA_24X7, fuso: "America/Sao_Paulo" }, [],
    );
    expect(oitoPorCinco.segundosDeJanela).toBe(50 * 3600);
    expect(vinteQuatro.segundosDeJanela).toBe(168 * 3600);
    expect(orcamentoRestante(oitoPorCinco, 99.9)).toBe(180);
    expect(orcamentoRestante(vinteQuatro, 99.9)).toBe(605);
  });

  it("o orçamento consumido reduz o restante e não fica negativo", () => {
    const d = calcularDisponibilidade(periodo, SP, [{ de: emSP(2, 10), ate: emSP(2, 12) }]);
    expect(orcamentoRestante(d, 99.9)).toBe(0);
  });
});
