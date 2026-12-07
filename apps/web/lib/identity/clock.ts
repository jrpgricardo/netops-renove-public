/**
 * T125 · Tolerância de relógio e estado de tempo/NTP (FR-034, ADR-0012).
 *
 * **±60 segundos**, o mesmo número do worker (`netops_worker/identity/clock.py`)
 * — divergir faria os dois lados discordarem sobre a mesma claim, e a recusa
 * apareceria de um lado só.
 *
 * Com mTLS, deriva de relógio vira **falha de certificado**: um certificado
 * recém-emitido é rejeitado como "ainda não válido" quando o relógio adianta, e
 * o operador investiga a PKI enquanto o problema é NTP. Por isso o estado de
 * tempo é reportado **separado** de falha de certificado (FR-039): as duas
 * causas pedem ações diferentes.
 */

/** ±60 s (ADR-0012). NTP sincronizado é pré-requisito de instalação. */
export const TOLERANCIA_SEGUNDOS = 60;

/** O dobro da tolerância: além disso, claims legítimas já estão sendo recusadas. */
export const DERIVA_CRITICA_SEGUNDOS = TOLERANCIA_SEGUNDOS * 2;

export type EstadoTempo = "sincronizado" | "deriva" | "deriva_critica" | "desconhecido";

export type Relogio = {
  estado: EstadoTempo;
  /** Positiva = relógio local adiantado em relação à referência. */
  derivaSegundos: number | null;
  /** Frase acionável. Nunca ecoa configuração nem valor de segredo. */
  detalhe: string;
};

/**
 * Classifica uma deriva medida.
 *
 * `null` é **desconhecido**, jamais "sincronizado": afirmar saúde sem ter
 * medido é pior que admitir que não se sabe — o painel mostraria verde para um
 * componente que ninguém observou.
 */
export function classificarDeriva(derivaSegundos: number | null): Relogio {
  if (derivaSegundos === null) {
    return {
      estado: "desconhecido",
      derivaSegundos: null,
      detalhe: "não foi possível medir a deriva de relógio; verifique o serviço de tempo",
    };
  }

  const absoluta = Math.abs(derivaSegundos);
  const sinal = derivaSegundos >= 0 ? "+" : "";

  if (absoluta >= DERIVA_CRITICA_SEGUNDOS) {
    return {
      estado: "deriva_critica",
      derivaSegundos,
      detalhe:
        `deriva de ${sinal}${derivaSegundos.toFixed(1)}s excede o dobro da tolerância de ` +
        `${TOLERANCIA_SEGUNDOS}s; claims válidas estão sendo recusadas — corrija o NTP, ` +
        "não os certificados",
    };
  }
  if (absoluta > TOLERANCIA_SEGUNDOS) {
    return {
      estado: "deriva",
      derivaSegundos,
      detalhe:
        `deriva de ${sinal}${derivaSegundos.toFixed(1)}s ultrapassa a tolerância de ` +
        `${TOLERANCIA_SEGUNDOS}s; verifique a sincronização de tempo antes que recusas comecem`,
    };
  }
  return {
    estado: "sincronizado",
    derivaSegundos,
    detalhe: `deriva de ${sinal}${derivaSegundos.toFixed(1)}s dentro da tolerância de ${TOLERANCIA_SEGUNDOS}s`,
  };
}

/** `true` enquanto a fronteira ainda absorve a deriva. */
export function dentroDaTolerancia(r: Relogio): boolean {
  return r.estado === "sincronizado" || r.estado === "deriva";
}

/**
 * Compara o relógio local com um instante de referência, em segundos.
 *
 * A referência é o horário que a contraparte informa. O que quebra a fronteira
 * é a **discordância entre os dois lados**, não o desvio de ambos em relação a
 * um relógio atômico — e o worker não tem egress para consultar NTP por conta
 * própria (ADR-0010).
 */
export function medirDeriva(instanteRemotoSegundos: number | null, agoraMs = Date.now()): Relogio {
  if (instanteRemotoSegundos === null) return classificarDeriva(null);
  return classificarDeriva(agoraMs / 1000 - instanteRemotoSegundos);
}

/**
 * Aplica a tolerância nos dois sentidos. É o que a validação de `exp`/`nbf`
 * usa: comparar cru faria um relógio adiantado dentro da margem aceita rejeitar
 * claim recém-emitida, e o sintoma mandaria alguém investigar o certificado.
 */
export function dentroDaJanela(
  valorSegundos: number,
  referenciaSegundos: number,
  toleranciaSegundos = TOLERANCIA_SEGUNDOS,
): boolean {
  return Math.abs(valorSegundos - referenciaSegundos) <= toleranciaSegundos;
}
