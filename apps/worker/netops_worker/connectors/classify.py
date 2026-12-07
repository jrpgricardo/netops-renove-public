"""Classificação do resultado de uma verificação (T319, FR-029, ADR-0017).

Sete estados, e cada um existe porque pede uma AÇÃO diferente. Um estado que não
muda o que se faz a seguir não precisa existir; estes sete mudam.

A regra que a ADR-0017 fixa e que este módulo implementa: **TLS prevalece sobre
tempo limite**. Quando a falha ocorre no handshake e o limite estoura junto, a
causa acionável é o certificado — reportar tempo limite mandaria o operador
investigar latência enquanto o problema é a cadeia.
"""

from __future__ import annotations

import ssl
from typing import Any, Final, Literal

Estado = Literal[
    "disponivel",
    "indisponivel",
    "erro_tls",
    "falha_autenticacao",
    "autorizacao_insuficiente",
    "resposta_invalida",
    "tempo_limite",
]

#: Versões mínimas que a plataforma sabe atender. Abaixo disto o serviço está de
#: pé e responde certo — só não é atendível, o que é `resposta_invalida` com a
#: versão observada no erro.
VERSAO_MINIMA: Final[dict[str, tuple[int, ...]]] = {
    "nautobot": (1, 6),
    "oxidized": (0, 29),
}


def _versao(texto: str) -> tuple[int, ...]:
    partes = []
    for pedaco in texto.split(".")[:3]:
        digitos = "".join(c for c in pedaco if c.isdigit())
        partes.append(int(digitos) if digitos else 0)
    return tuple(partes)


def classificar_excecao(erro: BaseException) -> Estado:
    """Classifica a falha de transporte.

    A ordem é a decisão: TLS é testado ANTES de tempo limite, porque uma falha de
    handshake que também estoura o relógio é, para quem vai agir, um problema de
    certificado.
    """
    # `SSLError` cobre certificado expirado, cadeia desconhecida e revogação.
    # `SSLCertVerificationError` é subclasse dela.
    if isinstance(erro, ssl.SSLError):
        return "erro_tls"

    texto = f"{type(erro).__name__} {erro}"
    if _parece_tls(texto):
        return "erro_tls"
    if _parece_timeout(erro, texto):
        return "tempo_limite"
    return "indisponivel"


def _parece_tls(texto: str) -> bool:
    marcas = (
        "certificate",
        "CERTIFICATE_VERIFY_FAILED",
        "self-signed",
        "self signed",
        "unable to get local issuer",
        "SSLError",
        "SSLCertVerificationError",
        "tlsv1",
        "wrong version number",
    )
    return any(m.lower() in texto.lower() for m in marcas)


def _parece_timeout(erro: BaseException, texto: str) -> bool:
    if isinstance(erro, TimeoutError):
        return True
    nomes = ("ConnectTimeout", "ReadTimeout", "PoolTimeout", "TimeoutException")
    return type(erro).__name__ in nomes or "timed out" in texto.lower()


def classificar_resposta(
    status: int,
    corpo: Any,
    tipo_conector: str,
) -> tuple[Estado, str | None]:
    """Classifica a resposta recebida. Devolve o estado e o detalhe do erro.

    O detalhe volta CRU daqui — quem o sanitiza é `sanitize.py`, e a separação é
    deliberada: classificar e sanitizar são responsabilidades diferentes, e
    misturá-las faria a sanitização depender de quem lembra de chamá-la.
    """
    # 401 e 403 são estados DISTINTOS: "você não é quem diz ser" e "você é, mas
    # não pode". Uma pede rotação de credencial, a outra pede ajuste de perfil no
    # sistema do cliente. Confundi-las faria alguém rotacionar uma credencial boa.
    #
    # SEM detalhe nos dois: a ação de `sanitize.py` já diz tudo o que há para
    # dizer, e um detalhe que apenas repete a ação produz "o serviço recusou a
    # credencial; o serviço recusou a credencial; rotacione-a" — texto que o
    # operador lê duas vezes para extrair uma informação. Detalhe existe para
    # ACRESCENTAR (o status, a versão, o formato), nunca para ecoar.
    if status == 401:
        return "falha_autenticacao", None
    if status == 403:
        return "autorizacao_insuficiente", None

    if status >= 500:
        # 5xx é o serviço dizendo que ele mesmo está mal. Está de pé — responde —
        # mas não atende: `resposta_invalida` descreve isso melhor que
        # `indisponivel`, que sugere problema de rede.
        return "resposta_invalida", f"o serviço respondeu com erro interno (HTTP {status})"

    if status != 200:
        return "resposta_invalida", f"resposta inesperada do serviço (HTTP {status})"

    if not isinstance(corpo, dict):
        # Um portal de login devolvendo HTML onde se espera JSON: o serviço está
        # de pé, e o endereço aponta para o lugar errado.
        return "resposta_invalida", "o endereço não respondeu no formato da API"

    versao = corpo.get("version")
    if not isinstance(versao, str):
        return "resposta_invalida", "a resposta não declara a versão do serviço"

    minima = VERSAO_MINIMA.get(tipo_conector)
    if minima is not None and _versao(versao) < minima:
        # A VERSÃO OBSERVADA entra no erro: é o dado que resolve o caso, e não é
        # segredo.
        minima_txt = ".".join(str(p) for p in minima)
        return (
            "resposta_invalida",
            f"versão {versao} do serviço é anterior à mínima atendida ({minima_txt})",
        )

    return "disponivel", None
