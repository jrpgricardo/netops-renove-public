/**
 * T139 · Alerta de vencimento de certificado (FR-034).
 *
 * **30 dias para atenção, 7 para crítico.** Certificado prestes a expirar
 * **alerta antes de falhar** — o ADR-0010 nomeia isso como a contrapartida do
 * custo de manter uma PKI: a superfície de ataque cresce, e a compensação é que
 * a expiração deixa de ser surpresa.
 *
 * Sem o alerta, o sintoma chega como fronteira recusando tudo às três da manhã,
 * e quem atende investiga rede antes de investigar data.
 */

export const DIAS_ATENCAO = 30;
export const DIAS_CRITICO = 7;

export type SeveridadeVencimento = "ok" | "atencao" | "critico" | "vencido";

export type AvisoVencimento = {
  severidade: SeveridadeVencimento;
  /** Dias inteiros até o vencimento. Negativo quando já venceu. */
  diasRestantes: number;
  /** Frase acionável. Nunca contém material do certificado. */
  mensagem: string;
  /** Identificação legível: nome da identidade ou do serviço. */
  certificado: string;
};

export function avaliarVencimento(
  certificado: string,
  expiraEm: Date,
  agora: Date = new Date(),
): AvisoVencimento {
  const msPorDia = 86_400_000;
  // `floor` e não `round`: faltando 7,9 dias, o alerta é de 7 — arredondar para
  // cima daria um dia a mais de folga que não existe.
  const diasRestantes = Math.floor((expiraEm.getTime() - agora.getTime()) / msPorDia);

  if (diasRestantes < 0) {
    return {
      severidade: "vencido",
      diasRestantes,
      certificado,
      mensagem:
        `o certificado de ${certificado} venceu há ${Math.abs(diasRestantes)} dia(s); ` +
        "a fronteira está recusando — rotacione pela PKI interna",
    };
  }
  if (diasRestantes <= DIAS_CRITICO) {
    return {
      severidade: "critico",
      diasRestantes,
      certificado,
      mensagem:
        `o certificado de ${certificado} vence em ${diasRestantes} dia(s); ` +
        "rotacione agora — depois do vencimento, a fronteira recusa tudo",
    };
  }
  if (diasRestantes <= DIAS_ATENCAO) {
    return {
      severidade: "atencao",
      diasRestantes,
      certificado,
      mensagem:
        `o certificado de ${certificado} vence em ${diasRestantes} dia(s); ` +
        "programe a rotação pela PKI interna",
    };
  }
  return {
    severidade: "ok",
    diasRestantes,
    certificado,
    mensagem: `o certificado de ${certificado} vence em ${diasRestantes} dia(s)`,
  };
}

/** Os que precisam de ação, do mais urgente para o menos. */
export function pendentes(avisos: readonly AvisoVencimento[]): AvisoVencimento[] {
  const ordem: Record<SeveridadeVencimento, number> = { vencido: 0, critico: 1, atencao: 2, ok: 3 };
  return avisos
    .filter((a) => a.severidade !== "ok")
    .sort((a, b) => ordem[a.severidade] - ordem[b.severidade] || a.diasRestantes - b.diasRestantes);
}
