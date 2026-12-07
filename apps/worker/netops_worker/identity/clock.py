"""T125 · Tolerância de relógio e estado de tempo/NTP (FR-034, ADR-0012).

**±60 segundos, com NTP sincronizado como pré-requisito de instalação.**

Por que o número importa. Com mTLS, deriva de relógio vira *falha de
certificado*: um certificado recém-emitido é rejeitado como "ainda não válido"
quando o relógio adianta, e o operador vai investigar a PKI enquanto o problema
é NTP. Uma tolerância pequena demais transforma soluço de relógio em incidente
de certificado; grande demais aceita certificado já expirado.

As alternativas foram rejeitadas no ADR-0012: ±300 s toleraria ambiente sem NTP
ao custo de aceitar certificado até cinco minutos depois de expirar; sem
tolerância, o padrão varia entre o TLS do Python e o do Node, e os dois lados
discordariam sobre o mesmo certificado.

**A deriva é estado próprio, não um erro genérico.** ``EstadoTempo`` é reportado
à superfície de saúde separado de falha de certificado, porque as duas causas
exigem ações diferentes: uma pede NTP, a outra pede rotação.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from enum import StrEnum
from typing import Final

#: ±60 s (ADR-0012). O mesmo número vale na aplicação — divergir faria os dois
#: lados discordarem sobre a mesma claim.
TOLERANCIA_S: Final = 60

#: Acima disto a deriva é crítica: o dobro da tolerância significa que nem a
#: margem cobre mais, e claims legítimas já estão sendo recusadas.
DERIVA_CRITICA_S: Final = TOLERANCIA_S * 2


class EstadoTempo(StrEnum):
    """Estado do relógio, reportado separado de falha de certificado."""

    SINCRONIZADO = "sincronizado"
    #: Deriva perceptível, ainda dentro da margem que a fronteira absorve.
    DERIVA = "deriva"
    #: Além do dobro da tolerância: claims válidas já estão sendo recusadas.
    DERIVA_CRITICA = "deriva_critica"
    #: Não foi possível medir. NÃO é o mesmo que sincronizado — afirmar saúde
    #: sem ter medido é pior que admitir que não se sabe.
    DESCONHECIDO = "desconhecido"


@dataclass(frozen=True)
class Relogio:
    """Leitura do estado de tempo, para a superfície de saúde (FR-039)."""

    estado: EstadoTempo
    #: Diferença observada, em segundos. Positiva = relógio local adiantado.
    deriva_s: float | None
    #: Frase acionável. Nunca ecoa valor de configuração nem de segredo.
    detalhe: str

    @property
    def dentro_da_tolerancia(self) -> bool:
        return self.estado is EstadoTempo.SINCRONIZADO or self.estado is EstadoTempo.DERIVA


def classificar_deriva(deriva_s: float | None) -> Relogio:
    """Classifica uma deriva medida. ``None`` é desconhecido, nunca saudável."""
    if deriva_s is None:
        return Relogio(
            EstadoTempo.DESCONHECIDO,
            None,
            "não foi possível medir a deriva de relógio; verifique o serviço de tempo",
        )

    absoluta = abs(deriva_s)
    if absoluta >= DERIVA_CRITICA_S:
        return Relogio(
            EstadoTempo.DERIVA_CRITICA,
            deriva_s,
            f"deriva de {deriva_s:+.1f}s excede o dobro da tolerância de {TOLERANCIA_S}s; "
            "claims válidas estão sendo recusadas — corrija o NTP, não os certificados",
        )
    if absoluta > TOLERANCIA_S:
        return Relogio(
            EstadoTempo.DERIVA,
            deriva_s,
            f"deriva de {deriva_s:+.1f}s ultrapassa a tolerância de {TOLERANCIA_S}s; "
            "verifique a sincronização de tempo antes que recusas comecem",
        )
    return Relogio(
        EstadoTempo.SINCRONIZADO,
        deriva_s,
        f"deriva de {deriva_s:+.1f}s dentro da tolerância de {TOLERANCIA_S}s",
    )


def medir_deriva(instante_remoto_s: float | None, agora_s: float | None = None) -> Relogio:
    """Compara o relógio local com um instante de referência.

    A referência é o horário que a APLICAÇÃO informa na requisição — não um
    servidor NTP consultado daqui. O worker não tem egress além de ``web:3443``
    (ADR-0010), então medir contra a contraparte é a medida disponível, e é a
    que importa: o que quebra a fronteira é a discordância entre os dois lados,
    não o desvio de ambos em relação a um relógio atômico.
    """
    if instante_remoto_s is None:
        return classificar_deriva(None)
    agora = time.time() if agora_s is None else agora_s
    return classificar_deriva(agora - instante_remoto_s)


def dentro_da_janela(
    valor_s: float, referencia_s: float, tolerancia_s: int = TOLERANCIA_S
) -> bool:
    """Aplica a tolerância em ambos os sentidos.

    Usada pela validação da claim: ``exp`` e ``nbf`` são comparados com esta
    margem, e não crus. Sem ela, um worker com relógio adiantado dentro da
    margem aceita rejeitaria claim recém-emitida — e o sintoma ("ainda não
    válida") mandaria alguém investigar o certificado.
    """
    return abs(valor_s - referencia_s) <= tolerancia_s
