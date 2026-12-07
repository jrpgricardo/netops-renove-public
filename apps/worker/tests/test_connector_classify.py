"""T312 · Classificação dos estados de conector (FR-029, ADR-0017).

A regra que estes casos fixam: **TLS prevalece sobre tempo limite**. Quando a
falha ocorre no handshake e o relógio estoura junto, a causa acionável é o
certificado — reportar tempo limite mandaria o operador investigar latência
enquanto o problema é a cadeia. É o mesmo engano que FR-034 proíbe na fronteira
interna, e que a sondagem do 1A.2 chegou a cometer.
"""

from __future__ import annotations

import ssl

import pytest

from netops_worker.connectors.classify import (
    VERSAO_MINIMA,
    classificar_excecao,
    classificar_resposta,
)


class TimeoutSimuladoError(Exception):
    """Nome que o httpx usa; o que importa para a classificação é o nome."""


TimeoutSimuladoError.__name__ = "ConnectTimeout"


def test_certificado_expirado_e_erro_tls() -> None:
    erro = ssl.SSLCertVerificationError("certificate has expired")
    assert classificar_excecao(erro) == "erro_tls"


def test_autoridade_desconhecida_e_erro_tls() -> None:
    erro = Exception("unable to get local issuer certificate")
    assert classificar_excecao(erro) == "erro_tls"


def test_tls_prevalece_sobre_tempo_limite() -> None:
    """A regra central da ADR-0017."""
    # Falha de handshake que também menciona estouro de relógio.
    erro = ssl.SSLError("_ssl.c:1000: handshake operation timed out")
    # Se a ordem das checagens invertesse, isto viraria `tempo_limite` e o
    # operador iria investigar latência por um problema de certificado.
    assert classificar_excecao(erro) == "erro_tls"


def test_tempo_limite_puro_continua_tempo_limite() -> None:
    # O outro lado da distinção precisa permanecer, senão a regra vira "tudo é
    # TLS" e para de informar.
    assert classificar_excecao(TimeoutSimuladoError("timed out")) == "tempo_limite"
    assert classificar_excecao(TimeoutError()) == "tempo_limite"


def test_conexao_recusada_e_indisponivel() -> None:
    assert classificar_excecao(ConnectionRefusedError("ECONNREFUSED")) == "indisponivel"


def test_401_e_403_sao_estados_distintos() -> None:
    autenticacao, _ = classificar_resposta(401, {}, "nautobot")
    autorizacao, _ = classificar_resposta(403, {}, "nautobot")
    # "Você não é quem diz ser" e "você é, mas não pode" pedem ações opostas:
    # rotacionar credencial e ajustar perfil. Confundi-las faria alguém
    # rotacionar uma credencial perfeitamente boa.
    assert autenticacao == "falha_autenticacao"
    assert autorizacao == "autorizacao_insuficiente"


def test_corpo_que_nao_e_json_e_resposta_invalida() -> None:
    estado, detalhe = classificar_resposta(200, "<html>portal de login</html>", "nautobot")
    # O serviço está DE PÉ. Classificá-lo como indisponível mandaria alguém
    # investigar rede por um endereço apontado para o lugar errado.
    assert estado == "resposta_invalida"
    assert detalhe is not None


def test_erro_interno_do_servico_nao_e_indisponibilidade() -> None:
    estado, _ = classificar_resposta(503, {}, "oxidized")
    assert estado == "resposta_invalida"


def test_http_4xx_generico_traz_status_no_detalhe() -> None:
    # 404/418 etc. não são 401/403 nem 5xx — caem no ramo genérico.
    estado, detalhe = classificar_resposta(404, {}, "nautobot")
    assert estado == "resposta_invalida"
    assert detalhe is not None and "404" in detalhe


def test_versao_incompativel_traz_a_versao_observada() -> None:
    estado, detalhe = classificar_resposta(200, {"status": "ok", "version": "0.9.1"}, "nautobot")
    assert estado == "resposta_invalida"
    # A versão observada é o dado que resolve o caso, e não é segredo.
    assert detalhe is not None and "0.9.1" in detalhe


def test_versao_atendida_e_disponivel() -> None:
    estado, detalhe = classificar_resposta(200, {"status": "ok", "version": "2.1.0"}, "nautobot")
    assert (estado, detalhe) == ("disponivel", None)


def test_resposta_sem_versao_e_invalida() -> None:
    estado, _ = classificar_resposta(200, {"status": "ok"}, "oxidized")
    assert estado == "resposta_invalida"


@pytest.mark.parametrize("tipo", ["nautobot", "oxidized"])
def test_todo_tipo_declara_versao_minima(tipo: str) -> None:
    # Tipo sem mínima declarada aceitaria qualquer versão em silêncio.
    assert tipo in VERSAO_MINIMA


def test_os_sete_estados_sao_alcancaveis() -> None:
    """SC-014: os sete precisam ser produzidos, não apenas declarados."""
    alcancados = {
        classificar_resposta(200, {"status": "ok", "version": "2.1.0"}, "nautobot")[0],
        classificar_excecao(ConnectionRefusedError()),
        classificar_excecao(ssl.SSLError("certificate has expired")),
        classificar_resposta(401, {}, "nautobot")[0],
        classificar_resposta(403, {}, "nautobot")[0],
        classificar_resposta(200, "html", "nautobot")[0],
        classificar_excecao(TimeoutError()),
    }
    assert alcancados == {
        "disponivel",
        "indisponivel",
        "erro_tls",
        "falha_autenticacao",
        "autorizacao_insuficiente",
        "resposta_invalida",
        "tempo_limite",
    }
