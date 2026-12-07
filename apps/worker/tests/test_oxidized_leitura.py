"""Leitura Oxidized com respostas no formato do contrato oficial pinado."""

from __future__ import annotations

from typing import Any

import httpx

from netops_worker.connectors.oxidized_leitura import comparar_mascarado, ler_backup, mascarar

SEGREDO = "NetopsSegredoTeste-9f3a"
BASE = "https://oxidized.lab"
OID_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
OID_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"


class RespostaFake:
    def __init__(self, status_code: int, payload: Any | None) -> None:
        self.status_code = status_code
        self._payload = payload

    def json(self) -> Any:
        if self._payload is None:
            raise ValueError("sem json")
        return self._payload


class ClienteFake:
    def __init__(self, rotas: dict[str, RespostaFake], **kwargs: object) -> None:
        self.rotas = rotas
        self.kwargs = kwargs
        self.gets: list[tuple[str, dict[str, str] | None]] = []

    def __enter__(self) -> ClienteFake:
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def get(
        self,
        url: str,
        headers: dict[str, str] | None = None,
        params: dict[str, str] | None = None,
    ) -> RespostaFake:
        self.gets.append((url, headers))
        for chave in ("/node/version/view.json", "/node/version.json", "/nodes.json"):
            if url.endswith(chave):
                return self.rotas[chave]
        raise AssertionError(url)


def _fabrica(rotas: dict[str, RespostaFake]) -> type[httpx.Client]:
    def construir(**kwargs: object) -> ClienteFake:
        return ClienteFake(rotas, **kwargs)

    return construir  # type: ignore[return-value]


def _nos() -> RespostaFake:
    return RespostaFake(
        200,
        [
            {
                "name": "sw-core",
                "group": "default",
                "status": "success",
                "time": "2026-10-01 12:00:00 UTC",
                "vars": {"ssh_pass": SEGREDO},
            }
        ],
    )


def test_lista_versoes_e_nao_devolve_vars() -> None:
    rotas = {
        "/nodes.json": _nos(),
        "/node/version.json": RespostaFake(
            200,
            [
                {"oid": OID_A, "date": "2026-10-01 12:00:00 UTC", "message": SEGREDO},
                {"oid": OID_B, "date": "2026-10-02 12:00:00 UTC"},
            ],
        ),
        "/node/version/view.json": RespostaFake(200, ["nao deveria ser lido\n"]),
    }
    resultado = ler_backup(BASE, "token-efemero", "sw-core", None, cliente=_fabrica(rotas))
    assert resultado.estado == "disponivel"
    assert resultado.status == "success"
    assert [v.oid for v in resultado.versions] == [OID_A, OID_B]
    assert SEGREDO not in str(resultado)


def test_objeto_de_saude_nao_e_lista_de_nos() -> None:
    rotas = {
        "/nodes.json": RespostaFake(200, {"version": "0.34.0"}),
        "/node/version.json": RespostaFake(200, []),
        "/node/version/view.json": RespostaFake(200, []),
    }
    resultado = ler_backup(BASE, "token-efemero", "sw-core", None, cliente=_fabrica(rotas))
    assert resultado.estado == "indisponivel"
    assert resultado.versions == []


def test_versao_unica_mascarada_nao_devolve_segredo() -> None:
    blob = f"hostname sw\n password {SEGREDO}\n ntp server 10.0.0.1\n"
    rotas = {
        "/nodes.json": _nos(),
        "/node/version.json": RespostaFake(200, [{"oid": OID_A, "date": "d1"}]),
        "/node/version/view.json": RespostaFake(200, None),
    }

    class Cliente(ClienteFake):
        def get(
            self,
            url: str,
            headers: dict[str, str] | None = None,
            params: dict[str, str] | None = None,
        ) -> RespostaFake:
            if url.endswith("/node/version/view.json"):
                self.gets.append((url, headers))
                return RespostaFake(200, [linha + "\n" for linha in blob.splitlines()])
            return super().get(url, headers, params)

    def construir(**kwargs: object) -> Cliente:
        return Cliente(rotas, **kwargs)

    resultado = ler_backup(
        BASE,
        "token-efemero",
        "sw-core",
        None,
        oid_view=OID_A,
        cliente=construir,  # type: ignore[arg-type]
    )
    assert resultado.estado == "disponivel"
    assert any("ntp server" in linha for linha in resultado.lines)
    assert SEGREDO not in "\n".join(resultado.lines)
    assert "[linha sensível omitida]" not in resultado.lines
    assert resultado.added == []
    assert resultado.removed == []


def test_diff_mostra_inclusao_e_remocao_sem_o_segredo() -> None:
    antes = f"interface Gi0\n password {SEGREDO}\n description antiga\n"
    depois = f"interface Gi0\n password {SEGREDO}\n description nova\n"
    rotas = {
        "/nodes.json": _nos(),
        "/node/version.json": RespostaFake(
            200,
            [{"oid": OID_A, "date": "d1"}, {"oid": OID_B, "date": "d2"}],
        ),
        "/node/version/view.json": RespostaFake(200, None),
    }
    blobs = [antes, depois]

    class ClienteSequencial(ClienteFake):
        def get(
            self,
            url: str,
            headers: dict[str, str] | None = None,
            params: dict[str, str] | None = None,
        ) -> RespostaFake:
            if url.endswith("/node/version/view.json"):
                self.gets.append((url, headers))
                texto = blobs.pop(0)
                return RespostaFake(200, [linha + "\n" for linha in texto.splitlines()])
            return super().get(url, headers, params)

    def construir(**kwargs: object) -> ClienteSequencial:
        return ClienteSequencial(rotas, **kwargs)

    resultado = ler_backup(
        BASE,
        "token-efemero",
        "sw-core",
        None,
        oid_a=OID_A,
        oid_b=OID_B,
        cliente=construir,  # type: ignore[arg-type]
    )
    assert any("description nova" in linha for linha in resultado.added)
    assert any("description antiga" in linha for linha in resultado.removed)
    assert SEGREDO not in resultado.added + resultado.removed


def test_cliente_envia_bearer_e_exige_tls() -> None:
    visto: dict[str, object] = {}

    class Cliente(ClienteFake):
        def __init__(self, **kwargs: object) -> None:
            super().__init__(
                {
                    "/nodes.json": _nos(),
                    "/node/version.json": RespostaFake(200, [{"oid": OID_A, "date": None}]),
                    "/node/version/view.json": RespostaFake(200, []),
                },
                **kwargs,
            )
            visto.update(kwargs)

    def construir(**kwargs: object) -> Cliente:
        return Cliente(**kwargs)

    ler_backup(BASE, "token-efemero", "sw-core", None, cliente=construir)  # type: ignore[arg-type]
    assert visto["follow_redirects"] is False
    assert visto["verify"] is not False


def test_no_sem_vinculo_na_lista_nao_e_sucesso() -> None:
    rotas = {
        "/nodes.json": RespostaFake(
            200,
            [{"name": "outro", "group": "default", "status": "success"}],
        ),
        "/node/version.json": RespostaFake(200, []),
        "/node/version/view.json": RespostaFake(200, []),
    }
    resultado = ler_backup(BASE, "token-efemero", "sw-core", None, cliente=_fabrica(rotas))
    assert resultado.estado == "no_ausente"
    assert resultado.status is None


def test_historico_indisponivel_quando_a_resposta_e_erro_textual() -> None:
    rotas = {
        "/nodes.json": _nos(),
        "/node/version.json": RespostaFake(200, ["node not found\n"]),
        "/node/version/view.json": RespostaFake(200, []),
    }
    resultado = ler_backup(BASE, "token-efemero", "sw-core", None, cliente=_fabrica(rotas))
    assert resultado.estado == "disponivel"
    assert resultado.history == "indisponivel"
    assert resultado.versions == []


def test_conector_indisponivel_nao_e_sucesso() -> None:
    class Quebrado:
        def __init__(self, **_kwargs: object) -> None:
            pass

        def __enter__(self) -> Any:
            raise httpx.ConnectError("falha")

        def __exit__(self, *_args: object) -> None:
            return None

    resultado = ler_backup(BASE, "token-efemero", "sw-core", None, cliente=Quebrado)  # type: ignore[arg-type]
    assert resultado.estado == "indisponivel"
    assert resultado.status != "success"
    assert SEGREDO not in (resultado.erro_sanitizado or "")


def test_bloco_privado_nao_entra_no_diff_como_remocao() -> None:
    pem = (
        "-----BEGIN RSA PRIVATE KEY-----\n"
        "AAAA\n"
        "-----END RSA PRIVATE KEY-----\n"
    )
    inclusoes, remocoes, incompleto = comparar_mascarado(
        f"hostname sw\n{pem}ntp server 1\n",
        "hostname sw\nntp server 1\n",
    )
    assert incompleto is True
    assert inclusoes == []
    assert remocoes == []
    assert "PRIVATE" not in inclusoes + remocoes
    assert "[bloco privado omitido]" not in inclusoes + remocoes


def test_omissao_nao_entra_no_diff_como_remocao() -> None:
    inclusoes, remocoes, incompleto = comparar_mascarado(
        "hostname sw\nenable secret 5 $1$abcdefgh\n",
        "hostname sw\n",
    )
    assert incompleto is True
    assert inclusoes == []
    assert remocoes == []
    assert "$1$abcdefgh" not in inclusoes + remocoes


def test_mascara_segredo_conhecido_e_nao_trata_formato_estranho_como_seguro() -> None:
    mascarado, incompleto = mascarar(f"password {SEGREDO}\nenable secret 5 $1$abcdefgh\n")
    assert SEGREDO not in mascarado
    assert "$1$abcdefgh" not in mascarado
    assert incompleto is True
    inclusoes, remocoes, _ = comparar_mascarado(
        f"hostname sw\n password {SEGREDO}\n",
        f"hostname sw\n password {SEGREDO}\n ntp server 10.0.0.1\n",
    )
    assert any("ntp server" in linha for linha in inclusoes)
    assert remocoes == []
    assert SEGREDO not in inclusoes + remocoes
