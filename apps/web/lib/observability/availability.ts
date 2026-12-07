/**
 * T167 · Janela operacional e cálculo de disponibilidade (FR-038, FR-041,
 * SC-012, ADR-0012).
 *
 * **A janela é PARÂMETRO, não constante embutida.** 24x7 é o caso em que os
 * sete dias vão de 00:00 a 24:00, e migrar para lá não pode exigir reescrever a
 * medição.
 *
 * O ponto que precisa estar escrito, e que a ADR-0012 faz questão de registrar:
 * **99,9% em 8x5 são cerca de 13 minutos por trimestre; em 24x7, cerca de 2.**
 * O mesmo número, uma exigência seis vezes menor. Quem trocar a janela não está
 * mexendo num parâmetro — está tornando a meta seis vezes mais estrita, e isso
 * não pode ser descoberto na primeira violação.
 *
 * Fora da janela **não conta para a meta, mas aparece no histórico**: uma
 * trilha que cai toda madrugada e volta às 8h atinge 100% na janela e está
 * claramente quebrada.
 */

export type Janela = {
  /** Dias da semana, 0 = domingo. 8x5 é [1,2,3,4,5]. */
  dias: readonly number[];
  /** Hora local de início, inclusive. */
  horaInicio: number;
  /** Hora local de fim, exclusiva. 24 significa até a virada do dia. */
  horaFim: number;
  /** IANA. Resolve horário de verão sozinho; deslocamento fixo erraria. */
  fuso: string;
};

/** A janela do piloto (ADR-0012): segunda a sexta, 08:00–18:00. */
export const JANELA_8X5: Omit<Janela, "fuso"> = {
  dias: [1, 2, 3, 4, 5],
  horaInicio: 8,
  horaFim: 18,
};

/** 24x7, para quando a instalação evoluir. Ver a nota dos 13 versus 2 minutos. */
export const JANELA_24X7: Omit<Janela, "fuso"> = {
  dias: [0, 1, 2, 3, 4, 5, 6],
  horaInicio: 0,
  horaFim: 24,
};

export type Intervalo = { de: Date; ate: Date };

/** Manutenção declarada ANTES. Excluída retroativamente vira desculpa. */
export type Manutencao = Intervalo & { declaradaEm: Date; responsavel: string };

export type Indisponibilidade = Intervalo;

export type Disponibilidade = {
  /** Segundos de janela no período — o denominador. */
  segundosDeJanela: number;
  /** Segundos de indisponibilidade DENTRO da janela — o numerador. */
  segundosIndisponivel: number;
  /** Percentual, com quatro casas: 99,9% precisa de resolução para ser lido. */
  percentual: number;
  /** Segundos fora da janela: não contam, mas aparecem. */
  segundosForaDaJanela: number;
  /** Segundos excluídos por manutenção declarada antes. */
  segundosEmManutencao: number;
  /** A janela vigente na medição, guardada com o resultado. */
  janela: Janela;
};

/** Hora local e dia da semana no fuso da organização, sem depender do fuso do host. */
function localDe(instante: Date, fuso: string): { dia: number; hora: number; minuto: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const partes = Object.fromEntries(fmt.formatToParts(instante).map((p) => [p.type, p.value]));
  const dias: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dia: dias[partes.weekday ?? "Sun"] ?? 0,
    // "24" aparece em algumas combinações de `hour12: false`; é meia-noite.
    hora: Number(partes.hour) % 24,
    minuto: Number(partes.minute),
  };
}

/** `true` quando o instante cai dentro da janela operacional. */
export function dentroDaJanela(instante: Date, janela: Janela): boolean {
  const { dia, hora, minuto } = localDe(instante, janela.fuso);
  if (!janela.dias.includes(dia)) return false;
  const emMinutos = hora * 60 + minuto;
  return emMinutos >= janela.horaInicio * 60 && emMinutos < janela.horaFim * 60;
}

const MINUTO_MS = 60_000;

/**
 * Calcula a disponibilidade no período.
 *
 * A varredura é por MINUTO. Resolução menor que isso não muda a decisão de
 * ninguém — 99,9% em 8x5 é da ordem de minutos — e uma varredura por segundo
 * custaria sessenta vezes mais para produzir o mesmo número arredondado.
 */
export function calcularDisponibilidade(
  periodo: Intervalo,
  janela: Janela,
  quedas: readonly Indisponibilidade[],
  manutencoes: readonly Manutencao[] = [],
): Disponibilidade {
  let segundosDeJanela = 0;
  let segundosIndisponivel = 0;
  let segundosForaDaJanela = 0;
  let segundosEmManutencao = 0;

  const dentroDe = (t: number, is: readonly Intervalo[]) =>
    is.some((i) => t >= i.de.getTime() && t < i.ate.getTime());

  for (let t = periodo.de.getTime(); t < periodo.ate.getTime(); t += MINUTO_MS) {
    const instante = new Date(t);
    const caiu = dentroDe(t, quedas);

    // Manutenção só exclui se foi declarada ANTES do início dela. Uma métrica
    // que se ajusta depois do fato não mede nada.
    const emManutencao = manutencoes.some(
      (m) => t >= m.de.getTime() && t < m.ate.getTime() && m.declaradaEm.getTime() <= m.de.getTime(),
    );

    if (!dentroDaJanela(instante, janela)) {
      // Fora da janela: não conta para a meta, mas o histórico registra.
      if (caiu) segundosForaDaJanela += 60;
      continue;
    }
    if (emManutencao) {
      if (caiu) segundosEmManutencao += 60;
      continue;
    }

    segundosDeJanela += 60;
    if (caiu) segundosIndisponivel += 60;
  }

  const percentual =
    segundosDeJanela === 0
      ? 100
      : Number((((segundosDeJanela - segundosIndisponivel) / segundosDeJanela) * 100).toFixed(4));

  return {
    segundosDeJanela,
    segundosIndisponivel,
    percentual,
    segundosForaDaJanela,
    segundosEmManutencao,
    // A janela vigente vai JUNTO do resultado: uma mudança futura de janela ou
    // de fuso não pode reinterpretar o que já foi medido.
    janela,
  };
}

/** Orçamento de erro restante, em segundos, para a meta declarada. */
export function orcamentoRestante(d: Disponibilidade, metaPercentual: number): number {
  const permitido = d.segundosDeJanela * (1 - metaPercentual / 100);
  return Math.max(0, Math.round(permitido - d.segundosIndisponivel));
}
