"""Verificação de saúde de conector, somente leitura (T318, T321, FR-028).

**Um GET por conector, e nada mais.** Não há caminho de escrita, importação de
inventário, leitura de configuração ou disparo de backup neste módulo — a
ausência é verificada por teste de contrato (FR-031, SR-017), não declarada.

**O segredo chega, é usado e some.** Ele vem na requisição mTLS da aplicação
(ADR-0016), entra na conexão e é descartado imediatamente: nunca em atributo de
instância, nunca em log, nunca de volta na resposta. O que atravessa a fronteira
de volta é estado, duração e erro **já sanitizado**.
"""

from __future__ import annotations

import os
import ssl
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

import httpx

from .classify import Estado, classificar_excecao, classificar_resposta
from .sanitize import sanitizar

#: Caminho de saúde por tipo. Somente leitura, e o mais barato que cada serviço
#: oferece — uma verificação que custa caro vira ela mesma um problema.
CAMINHO_DE_SAUDE: Final[dict[str, str]] = {
    "nautobot": "/api/status/",
    "oxidized": "/nodes.json",
}

TIMEOUT_PADRAO_MS: Final = 5_000


@dataclass(frozen=True)
class Resultado:
    """O que atravessa a fronteira de volta. **Nada além disto.**"""

    estado: Estado
    duracao_ms: int
    erro_sanitizado: str | None


def _cabecalho(tipo: str, segredo: str) -> dict[str, str]:
    """Monta a autorização. O valor vive nesta função e no socket, mais nada."""
    if tipo == "nautobot":
        return {"authorization": f"Token {segredo}"}
    return {"authorization": f"Bearer {segredo}"}


def contexto_tls_estrito() -> ssl.SSLContext:
    """Contexto usado quando o chamador quer fixar a política de TLS.

    Existe para que a verificação não herde uma configuração frouxa do processo:
    `erro_tls` só significa alguma coisa se o certificado for de fato validado.
    """
    ctx = ssl.create_default_context()
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    return ctx


def contexto_tls_egress() -> ssl.SSLContext:
    """Saída HTTPS — CAs públicas + CA de lab quando declarada.

    Em validação Compose, ``SSL_CERT_FILE`` aponta para a CA interna que assina
    o simulador Nautobot. Em produção o env não existe e só valem as CAs públicas.
    """
    ctx = contexto_tls_estrito()
    extra = os.environ.get("WORKER_EGRESS_CA") or os.environ.get("SSL_CERT_FILE")
    if extra and Path(extra).is_file():
        ctx.load_verify_locations(cafile=extra)
    return ctx


def verificar(
    tipo: str,
    base_url: str,
    segredo: str,
    timeout_ms: int = TIMEOUT_PADRAO_MS,
    cliente: type[httpx.Client] = httpx.Client,
) -> Resultado:
    """Faz UMA requisição de leitura e classifica o desfecho.

    O `finally` não guarda nada: não há o que limpar porque nada foi guardado. O
    segredo existe como parâmetro e dentro do cabeçalho da requisição, e os dois
    morrem com o quadro de pilha.
    """
    inicio = time.monotonic()
    caminho = CAMINHO_DE_SAUDE.get(tipo, "/")
    url = f"{base_url.rstrip('/')}{caminho}"

    try:
        # O contexto ESTRITO, e não `verify=True`.
        #
        # `verify=True` herda a configuração do processo, e um `SSL_CERT_FILE`
        # frouxo no ambiente mudaria o que a verificação valida sem tocar neste
        # arquivo. O contexto explícito fixa `check_hostname` e `CERT_REQUIRED`
        # aqui: `erro_tls` só significa alguma coisa se o certificado for de
        # fato validado, e a política precisa morar onde ela é lida.
        with cliente(
            timeout=timeout_ms / 1000, verify=contexto_tls_estrito(), follow_redirects=False
        ) as c:
            resposta = c.get(url, headers=_cabecalho(tipo, segredo))
    except BaseException as erro:  # noqa: BLE001 - toda falha vira estado, nenhuma escapa
        estado = classificar_excecao(erro)
        duracao = int((time.monotonic() - inicio) * 1000)
        # O erro CRU nunca chega ao chamador: `sanitizar` recebe `None` como
        # detalhe porque a mensagem da biblioteca pode carregar o endereço, o
        # cabeçalho ou o caminho do arquivo de certificado.
        return Resultado(estado, duracao, sanitizar(estado, None))

    duracao = int((time.monotonic() - inicio) * 1000)

    corpo: Any
    try:
        corpo = resposta.json()
    except ValueError:
        corpo = resposta.text[:0] or None

    estado, detalhe = classificar_resposta(resposta.status_code, corpo, tipo)
    return Resultado(estado, duracao, sanitizar(estado, detalhe))
