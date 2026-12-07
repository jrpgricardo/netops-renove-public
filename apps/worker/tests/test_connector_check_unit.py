"""T318/T330 · O cliente de verificação, nos caminhos que o simulado não alcança.

Os estados vêm de `test_connector_estados_reais.py`, contra um servidor de
verdade. O que sobra aqui são as decisões que não dependem de rede: o cabeçalho
por tipo, o formato do corpo e a política de TLS.
"""

from __future__ import annotations

import ssl

from netops_worker.connectors.check import (
    CAMINHO_DE_SAUDE,
    _cabecalho,
    contexto_tls_estrito,
)


def test_cada_tipo_tem_seu_esquema_de_autorizacao() -> None:
    # Nautobot fala `Token`, Oxidized fala `Bearer`. Mandar o esquema errado
    # produziria `falha_autenticacao` para uma credencial perfeitamente válida,
    # e alguém rotacionaria um segredo que estava certo.
    assert _cabecalho("nautobot", "s")["authorization"].startswith("Token ")
    assert _cabecalho("oxidized", "s")["authorization"].startswith("Bearer ")


def test_o_segredo_nao_fica_em_lugar_nenhum_alem_do_cabecalho() -> None:
    cab = _cabecalho("nautobot", "valor-efemero")
    # Uma única chave: nada de cópia "para log" ou "para retentativa".
    assert list(cab) == ["authorization"]


def test_caminho_de_saude_e_somente_de_leitura() -> None:
    for caminho in CAMINHO_DE_SAUDE.values():
        assert caminho.startswith("/")
        # Nenhum verbo de escrita no próprio caminho: a superfície é de
        # diagnóstico, e a ausência é verificada, não declarada (FR-031).
        for escrita in ("delete", "create", "sync", "import", "backup"):
            assert escrita not in caminho.lower()


def test_o_contexto_tls_e_estrito() -> None:
    ctx = contexto_tls_estrito()
    # Sem estes dois, `erro_tls` deixaria de significar alguma coisa: um
    # certificado vencido passaria como disponível.
    assert ctx.check_hostname is True
    assert ctx.verify_mode is ssl.CERT_REQUIRED
