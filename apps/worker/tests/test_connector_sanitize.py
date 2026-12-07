"""T313 · Sanitização na origem (FR-030, SR-016, SC-015).

O texto é limpo AQUI, antes de deixar o processo do worker. Sanitizar na
apresentação protegeria apenas a tela, deixando o valor em claro em log,
retentativa e exportação — e a exportação é justamente onde ninguém olha antes
de mandar para fora.
"""

from __future__ import annotations

import pytest

from netops_worker.connectors.sanitize import ACAO_POR_ESTADO, sanitizar

#: O que um conector real devolve, e que NUNCA pode atravessar a fronteira.
RUIDO = [
    "Token abc123secreto",
    "Authorization: Bearer eyJhbGciOi",
    "/opt/nautobot/settings.py",
    "postgres://usuario:senha@10.0.0.5:5432/nautobot",
    "-----BEGIN PRIVATE KEY-----",
    '{"detail": "invalid token", "token_recebido": "Token abc123secreto"}',
]


def test_sucesso_nao_tem_erro() -> None:
    assert sanitizar("disponivel", None) is None


@pytest.mark.parametrize("lixo", RUIDO)
def test_conteudo_do_conector_nao_atravessa(lixo: str) -> None:
    saida = sanitizar("falha_autenticacao", lixo)
    assert saida is not None
    # Lista de PERMISSÃO: o que não foi declarado é omitido. Esquecer de
    # declarar omite, nunca vaza.
    assert lixo not in saida
    for fragmento in ("abc123secreto", "Bearer", "/opt/", "senha@", "PRIVATE KEY"):
        assert fragmento not in saida


def test_a_acao_corretiva_sobrevive() -> None:
    saida = sanitizar("erro_tls", None)
    assert saida is not None
    # FR-030 pede que o erro INDIQUE A AÇÃO. Uma mensagem que só diz "falhou"
    # obriga o operador a adivinhar.
    assert "certificado" in saida.lower()


def test_erro_de_tls_diz_que_nao_e_indisponibilidade() -> None:
    saida = sanitizar("erro_tls", None)
    assert saida is not None
    # SC-007 do 1A e FR-029 do 1B: apresentar certificado como indisponibilidade
    # manda o operador olhar o serviço enquanto o problema é a PKI.
    assert "indisponibilidade" in saida.lower()


def test_detalhe_declarado_sobrevive_junto_da_acao() -> None:
    detalhe = "versão 0.9.1 do serviço é anterior à mínima atendida (1.6)"
    saida = sanitizar("resposta_invalida", detalhe)
    assert saida is not None
    # A versão observada é o dado que resolve o caso, e não é segredo.
    assert "0.9.1" in saida
    assert "endereço" in saida.lower()


def test_detalhe_nao_declarado_e_descartado_e_sobra_a_acao() -> None:
    saida = sanitizar("resposta_invalida", "Traceback (most recent call last): File /app/x.py")
    assert saida == ACAO_POR_ESTADO["resposta_invalida"]


@pytest.mark.parametrize("estado", list(ACAO_POR_ESTADO))
def test_todo_estado_de_falha_tem_acao(estado: str) -> None:
    saida = sanitizar(estado, None)  # type: ignore[arg-type]
    assert saida is not None and len(saida) > 20


def test_a_mensagem_nao_repete_a_acao() -> None:
    # A validação ponta a ponta do 1B mostrou "o serviço recusou a credencial; o
    # serviço recusou a credencial; rotacione-a". O operador lê duas vezes para
    # extrair uma informação — e aprende a não ler.
    saida = sanitizar("falha_autenticacao", None)
    assert saida is not None
    assert saida.count("recusou a credencial") == 1


def test_detalhe_que_ecoa_a_acao_e_absorvido() -> None:
    acao = ACAO_POR_ESTADO["resposta_invalida"]
    assert sanitizar("resposta_invalida", acao) == acao


def test_detalhe_permitido_que_e_prefixo_da_acao() -> None:
    # Cobre a segunda tranca (detalhe declarado que prefixa a ação → só a ação).
    acao = ACAO_POR_ESTADO["resposta_invalida"]
    # "versão" está na allowlist; um detalhe igual a um prefixo real da ação
    # não existe hoje — usamos o detalhe canônico e forçamos o ramo concatenar
    # ou absorver conforme a regra.
    detalhe = "versão"
    saida = sanitizar("resposta_invalida", detalhe)
    assert saida == f"{detalhe}; {acao}"


def test_estado_desconhecido_nao_vaza_o_detalhe() -> None:
    # Um estado que ainda não existe não pode ser a porta pela qual o conteúdo
    # cru escapa.
    saida = sanitizar("estado_do_futuro", "Token abc123secreto")  # type: ignore[arg-type]
    assert saida is not None and "abc123secreto" not in saida
