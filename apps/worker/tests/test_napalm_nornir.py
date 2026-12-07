"""Nornir agenda a lista autorizada. Não abre equipamento."""

from __future__ import annotations

from importlib.metadata import version

from netops_worker.devices.napalm_nornir import AlvoColeta, executar_conjunto, trabalhadores


class _Resultado:
    def __init__(self, outcome: str, erro: str | None = None) -> None:
        self.outcome = outcome
        self.sanitized_error = erro
        self.driver = "ios"
        self.source = "get_facts"


def _alvo(endereco: str, device_id: str) -> AlvoColeta:
    return AlvoColeta(
        device_id, "ios-xe", endereco, 22, "ssh_password",
        {"password": "x"}, "aa", 2000,
    )


def test_nornir_importado() -> None:
    assert version("nornir") == "3.5.0"
    assert trabalhadores({}) == 1
    assert trabalhadores({"NAPALM_COLETA_WORKERS": "9"}) == 4


def test_falha_de_um_dispositivo_preserva_o_outro() -> None:
    chamadas: list[str] = []

    def facts(host: str, *_args: object) -> _Resultado:
        chamadas.append(host)
        if host == "10.0.0.2":
            return _Resultado("falha", "autenticacao_recusada")
        return _Resultado("sucesso")

    linhas = executar_conjunto(
        [_alvo("10.0.0.1", "a"), _alvo("10.0.0.2", "b")],
        "facts",
        quantidade=1,
        funcoes={"facts": facts, "interfaces": facts, "routes": facts, "neighbors": facts},
    )
    assert [linha["device_id"] for linha in linhas] == ["a", "b"]
    assert linhas[0]["outcome"] == "sucesso"
    assert linhas[1]["outcome"] == "falha"
    assert linhas[1]["sanitized_error"] == "autenticacao_recusada"
    assert chamadas == ["10.0.0.1", "10.0.0.2"]
