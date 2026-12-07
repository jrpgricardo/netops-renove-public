"""T125 · Tolerância de relógio e estado de tempo/NTP (FR-034, ADR-0012).

O que se verifica aqui não é aritmética: é que **deriva de relógio tem estado
próprio**, distinto de falha de certificado. Com mTLS, relógio adiantado produz
"certificado ainda não válido", e o operador vai renovar um certificado
perfeitamente bom enquanto o problema é NTP. A separação existe para que a
mensagem aponte a causa.
"""

from __future__ import annotations

import pytest

from netops_worker.identity.clock import (
    DERIVA_CRITICA_S,
    TOLERANCIA_S,
    EstadoTempo,
    classificar_deriva,
    dentro_da_janela,
    medir_deriva,
)


def test_tolerancia_e_de_60_segundos() -> None:
    # O mesmo número da aplicação. Divergir faria os dois lados discordarem
    # sobre a mesma claim, e a recusa apareceria de um lado só.
    assert TOLERANCIA_S == 60
    assert DERIVA_CRITICA_S == 120


@pytest.mark.parametrize("deriva", [0, 1.5, -1.5, 59.9, -59.9, 60, -60])
def test_dentro_da_tolerancia_e_sincronizado(deriva: float) -> None:
    r = classificar_deriva(deriva)
    assert r.estado is EstadoTempo.SINCRONIZADO
    assert r.dentro_da_tolerancia


@pytest.mark.parametrize("deriva", [60.1, -60.1, 90, -119.9])
def test_acima_da_tolerancia_e_deriva(deriva: float) -> None:
    r = classificar_deriva(deriva)
    assert r.estado is EstadoTempo.DERIVA
    # Ainda absorvível: a fronteira funciona, mas alguém precisa olhar.
    assert r.dentro_da_tolerancia
    assert "sincronização de tempo" in r.detalhe


@pytest.mark.parametrize("deriva", [120, -120, 3600])
def test_deriva_critica_quando_excede_o_dobro(deriva: float) -> None:
    r = classificar_deriva(deriva)
    assert r.estado is EstadoTempo.DERIVA_CRITICA
    assert not r.dentro_da_tolerancia
    # A mensagem precisa mandar corrigir o NTP, não o certificado — é a
    # confusão que o ADR-0012 existe para evitar.
    assert "NTP" in r.detalhe
    assert "certificados" in r.detalhe


def test_nao_medido_e_desconhecido_e_nunca_saudavel() -> None:
    r = classificar_deriva(None)
    assert r.estado is EstadoTempo.DESCONHECIDO
    # Afirmar saúde sem ter medido é pior que admitir que não se sabe: o painel
    # mostraria verde para um componente que ninguém observou.
    assert not r.dentro_da_tolerancia
    assert r.deriva_s is None


def test_deriva_positiva_significa_relogio_local_adiantado() -> None:
    r = medir_deriva(instante_remoto_s=1_000, agora_s=1_030)
    assert r.deriva_s == pytest.approx(30)
    assert r.estado is EstadoTempo.SINCRONIZADO


def test_deriva_negativa_significa_relogio_local_atrasado() -> None:
    r = medir_deriva(instante_remoto_s=1_200, agora_s=1_000)
    assert r.deriva_s == pytest.approx(-200)
    assert r.estado is EstadoTempo.DERIVA_CRITICA


def test_sem_referencia_a_medida_e_desconhecida() -> None:
    assert medir_deriva(None).estado is EstadoTempo.DESCONHECIDO


@pytest.mark.parametrize(
    "valor,referencia,esperado",
    [
        (1000, 1000, True),
        (1060, 1000, True),
        (1000, 1060, True),
        (1061, 1000, False),
        (1000, 1061, False),
    ],
)
def test_janela_aplica_tolerancia_nos_dois_sentidos(
    valor: float, referencia: float, esperado: bool
) -> None:
    # Nos dois sentidos: comparar cru faria um relógio adiantado dentro da
    # margem aceita rejeitar claim recém-emitida.
    assert dentro_da_janela(valor, referencia) is esperado


def test_a_mensagem_nunca_ecoa_configuracao_nem_segredo() -> None:
    for deriva in (0, 90, 300, None):
        detalhe = classificar_deriva(deriva).detalhe.lower()
        for proibido in ("token", "senha", "secret", "chave", "bao_", "http://"):
            assert proibido not in detalhe, f"o detalhe não pode conter {proibido}"
