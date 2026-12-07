"""Testes CML controller RO — classificação, discovery e contrato de envelope."""

from __future__ import annotations

import inspect
import json
import ssl
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx

import netops_worker.devices.cml_client as cml_client
from netops_worker.devices.cml import ResultadoCml, _extrair_system_information, validar
from netops_worker.devices.validate import PedidoValidacao, executar

_FIXTURES = Path(__file__).parent / "fixtures"


def _resposta(status: int, corpo: object) -> httpx.Response:
    if isinstance(corpo, (dict, list)):
        texto = json.dumps(corpo)
    else:
        texto = str(corpo)
    req = httpx.Request("GET", "https://lab.example/api/v0/x")
    return httpx.Response(status, text=texto, request=req)


def _cliente_mock(fake_get: object) -> MagicMock:
    cliente = MagicMock()
    cliente.get = fake_get
    cliente.__enter__ = MagicMock(return_value=cliente)
    cliente.__exit__ = MagicMock(return_value=False)
    return cliente


def test_extrair_system_information_fixture() -> None:
    bruto = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    d = _extrair_system_information(bruto)
    assert d["target_role"] == "cml_controller"
    assert d["reported_product"] == "cml"
    assert d["controller_version"] == "2.10.0+build.13"
    assert d["controller_ready"] is True
    assert d["features_reported"] == []
    assert d["labs_visible_count"] is None
    assert d["partial"] is True


def test_extrair_parcial_nao_inventa_ready_features() -> None:
    bruto = json.loads((_FIXTURES / "cml_system_information_partial.json").read_text())
    d = _extrair_system_information(bruto)
    assert d["controller_version"] == "2.10.0+build.13"
    assert d["controller_ready"] is None
    assert d["features_reported"] is None
    assert d["labs_visible_count"] is None
    assert d["partial"] is True


def test_extrair_desconhecido_nao_inventa() -> None:
    d = _extrair_system_information({"unexpected": 1})
    assert d["controller_version"] is None
    assert d["controller_ready"] is None


def test_extrair_inesperado_fixture() -> None:
    bruto = json.loads((_FIXTURES / "cml_system_information_unexpected.json").read_text())
    d = _extrair_system_information(bruto)
    assert d["controller_version"] is None
    assert d["controller_ready"] is None
    assert d["features_reported"] is None
    assert d["partial"] is True


def test_extrair_nao_dict() -> None:
    d = _extrair_system_information(["not", "a", "dict"])
    assert d["controller_version"] is None
    assert d["partial"] is True


def test_cml_ssh_incompativel() -> None:
    r = validar("10.0.0.1", 443, "ssh_password", {"password": "x"}, None, 1000, False)
    assert r.verdict == "method_incompatible"


def test_cml_https_basic_incompativel() -> None:
    r = validar(
        "10.0.0.1",
        443,
        "https_basic",
        {"username": "a", "password": "b"},
        "tls",
        1000,
        False,
    )
    assert r.verdict == "method_incompatible"


def test_cml_host_identity_pending_sem_pin() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls-obs"),
        patch("netops_worker.devices.cml.abrir_cliente") as mock_abrir,
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "t"}, None, 1000, False)
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "tls-obs"
    mock_abrir.assert_not_called()


def test_cml_pin_conhecido_fp_nao_observavel_fail_closed() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value=None),
        patch("netops_worker.devices.cml.abrir_cliente") as mock_abrir,
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "t"}, "fp-conhecido", 1000, False)
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint is None
    mock_abrir.assert_not_called()


def test_cml_host_identity_tls() -> None:
    with patch("netops_worker.devices.cml._fingerprint_tls", return_value="fp-novo"):
        r = validar("10.0.0.1", 443, "api_token", {"token": "t"}, "fp-velho", 1000, False)
    assert r.verdict == "host_identity_untrusted"


def test_cml_publico_sem_token_sucesso_parcial() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        assert "system_information" in url
        return _resposta(200, info)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["partial"] is True
    assert r.discovery["labs_visible_count"] is None


def test_cml_jwt_auth_failure() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    chamadas: list[str] = []

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        chamadas.append(url)
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(401, {"description": "Unauthorized"})

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt-invalido"}, "tls", 2000, True)

    assert r.verdict == "auth_failure"
    assert len(chamadas) == 2


def test_cml_jwt_insufficient() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(403, {})

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt-ro"}, "tls", 2000, False)

    assert r.verdict == "insufficient_authorization"


def test_cml_jwt_success_contagem_labs() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    labs = json.loads((_FIXTURES / "cml_labs_list.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(200, labs)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt-ro"}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["partial"] is False
    assert r.discovery["labs_visible_count"] == 2
    assert "jwt-ro" not in (r.discovery.get("raw_redacted") or "")


def test_cml_labs_formato_inesperado_permanece_parcial() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    labs = json.loads((_FIXTURES / "cml_labs_unexpected.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(200, labs)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt-ro"}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["labs_visible_count"] is None
    assert r.discovery["partial"] is True


def test_cml_publico_sem_token_auth_failure() -> None:
    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return _resposta(401, {})

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, False)
    assert r.verdict == "auth_failure"


def test_cml_publico_sem_token_insufficient() -> None:
    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return _resposta(403, {})

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, False)
    assert r.verdict == "insufficient_authorization"


def test_cml_labs_http_inesperado() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(500, "erro")

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt"}, "tls", 2000, False)
    assert r.verdict == "unreachable"


def test_cml_labs_excecao_classificada() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    chamadas = {"n": 0}

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        chamadas["n"] += 1
        if "system_information" in url:
            return _resposta(200, info)
        raise httpx.TimeoutException("timed out")

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt"}, "tls", 2000, True)
    assert r.verdict == "timeout"
    assert chamadas["n"] == 2


def test_cml_contar_labs_envelope_data() -> None:
    from netops_worker.devices.cml import _contar_labs

    assert _contar_labs({"data": [{"id": "a"}, {"id": "b"}]}) == 2
    assert _contar_labs({"data": "x"}) is None


def test_cml_system_information_json_invalido() -> None:
    req = httpx.Request("GET", "https://lab.example/api/v0/system_information")
    resp = httpx.Response(200, text="not-json", request=req)

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return resp

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, True)
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["partial"] is True
    assert r.discovery["controller_version"] is None


def test_cml_extrair_tipos_invalidos() -> None:
    d = _extrair_system_information(
        {"version": 210, "ready": "yes", "features": "nope"},
    )
    assert d["controller_version"] == "210"
    assert d["controller_ready"] is None
    assert d["features_reported"] is None


def test_cml_timeout_classificado() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", side_effect=TimeoutError()),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 1000, False)
    assert r.verdict == "timeout"


def test_cml_httpx_timeout_classificado() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch(
            "netops_worker.devices.cml.abrir_cliente",
            side_effect=httpx.TimeoutException("timed out"),
        ),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 1000, False)
    assert r.verdict == "timeout"


def test_cml_tls_or_cert_error() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch(
            "netops_worker.devices.cml.abrir_cliente",
            side_effect=ssl.SSLError("certificate verify failed"),
        ),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 1000, False)
    assert r.verdict == "tls_or_cert_error"


def test_cml_protocol_unavailable() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch(
            "netops_worker.devices.cml.abrir_cliente",
            side_effect=ConnectionRefusedError("ECONNREFUSED"),
        ),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 1000, False)
    assert r.verdict == "protocol_unavailable"


def test_cml_unreachable_system_information() -> None:
    cliente = _cliente_mock(MagicMock(return_value=_resposta(502, "bad gateway")))

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=cliente),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, False)

    assert r.verdict == "unreachable"


def test_cml_connect_error_unreachable() -> None:
    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch(
            "netops_worker.devices.cml.abrir_cliente",
            side_effect=httpx.ConnectError("down"),
        ),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 1000, False)
    assert r.verdict == "unreachable"


def test_executar_plataforma_cml() -> None:
    fake = ResultadoCml(
        verdict="success",
        duration_ms=1,
        sanitized_error=None,
        observed_fingerprint="tls",
        observed_fingerprint_kind="tls",
        discovery={"target_role": "cml_controller", "partial": True},
    )
    with patch("netops_worker.devices.validate.validar_cml", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="cml",
                address="10.0.0.1",
                port=443,
                auth_method="api_token",
                secret={"token": ""},
                fixed_addresses=["10.0.0.1"],
                known_host_fingerprint="tls",
                include_discovery=True,
                timeout_ms=2000,
            ),
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["target_role"] == "cml_controller"


def test_contrato_envelope_sem_iosxe() -> None:
    """Controller CML não deve expor campos de nó IOS-XE (hostname de show version)."""
    bruto = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    d = _extrair_system_information(bruto)
    proibidos = {"reported_hostname", "os_version", "serial_number", "interface_count"}
    assert proibidos.isdisjoint(d.keys())


def test_cml_client_somente_get_leitura() -> None:
    """Regressão: adapter não pode expor mutação de lab/node."""
    publicos = [
        nome
        for nome, obj in inspect.getmembers(cml_client)
        if inspect.isfunction(obj) and obj.__module__ == cml_client.__name__
    ]
    proibidos = (
        "create",
        "start",
        "stop",
        "edit",
        "delete",
        "post",
        "put",
        "patch",
        "wipe",
    )
    for nome in publicos:
        assert not any(p in nome.lower() for p in proibidos), nome
    assert "get_system_information" in publicos
    assert "get_labs" in publicos
    src = Path(cml_client.__file__).read_text()
    for verbo in ("client.post", "client.put", "client.patch", "client.delete"):
        assert verbo not in src


# --- F1 simulador sintético ampliado (leitura controlada) ---

_JWT_SINTETICO = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.synthetic.lab"
_CAMPOS_IOSXE = frozenset(
    {"reported_hostname", "os_version", "serial_number", "interface_count"},
)


def test_cml_publico_pronto_fixture() -> None:
    """system_information ready=true → discovery parcial sem labs."""
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    assert info["ready"] is True

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        assert "Authorization" not in kwargs.get("headers", {})  # type: ignore[operator]
        assert "system_information" in url
        return _resposta(200, info)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["controller_ready"] is True
    assert r.discovery["controller_version"] == "2.10.0+build.13"
    assert r.discovery["partial"] is True
    assert r.discovery["labs_visible_count"] is None
    assert r.discovery["target_role"] == "cml_controller"


def test_cml_readiness_parcial_ready_false() -> None:
    info = json.loads((_FIXTURES / "cml_system_information_not_ready.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return _resposta(200, info)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["controller_ready"] is False
    assert r.discovery["features_reported"] == ["console"]
    assert r.discovery["partial"] is True


def test_cml_jwt_ausente_nao_chama_labs() -> None:
    """Labs indisponível sem auth: token vazio → só GET público."""
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    urls: list[str] = []

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        urls.append(url)
        assert kwargs.get("headers") in (None, {})
        return _resposta(200, info)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "   "}, "tls", 2000, True)

    assert r.verdict == "success"
    assert len(urls) == 1
    assert "system_information" in urls[0]
    assert "labs" not in urls[0]
    assert r.discovery is not None
    assert r.discovery["labs_visible_count"] is None


def test_cml_jwt_invalido_401_fixture() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    err = json.loads((_FIXTURES / "cml_error_401.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(401, err)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar(
            "10.0.0.1",
            443,
            "api_token",
            {"token": _JWT_SINTETICO},
            "tls",
            2000,
            True,
        )

    assert r.verdict == "auth_failure"
    assert r.sanitized_error is None
    assert _JWT_SINTETICO not in json.dumps(r.__dict__, default=str)


def test_cml_jwt_sem_escopo_403_fixture() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    err = json.loads((_FIXTURES / "cml_error_403_insufficient_scope.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        headers = kwargs.get("headers") or {}
        assert isinstance(headers, dict)
        assert headers.get("Authorization") == f"Bearer {_JWT_SINTETICO}"
        return _resposta(403, err)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar(
            "10.0.0.1",
            443,
            "api_token",
            {"token": _JWT_SINTETICO},
            "tls",
            2000,
            True,
        )

    assert r.verdict == "insufficient_authorization"
    assert _JWT_SINTETICO not in json.dumps(r.__dict__, default=str)
    assert "Bearer" not in json.dumps(r.__dict__, default=str)


def test_cml_system_information_404() -> None:
    err = json.loads((_FIXTURES / "cml_error_404.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return _resposta(404, err)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, False)

    assert r.verdict == "unreachable"
    assert r.sanitized_error is not None
    assert "404" in r.sanitized_error


def test_cml_labs_404() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    err = json.loads((_FIXTURES / "cml_error_404.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(404, err)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt"}, "tls", 2000, True)

    assert r.verdict == "unreachable"
    assert r.sanitized_error is not None
    assert "404" in r.sanitized_error
    # Discovery do público pode existir; labs não conta.
    assert r.discovery is not None
    assert r.discovery["labs_visible_count"] is None


def test_cml_labs_lista_vazia_completa() -> None:
    info = json.loads((_FIXTURES / "cml_system_information.json").read_text())
    labs = json.loads((_FIXTURES / "cml_labs_empty.json").read_text())

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(200, labs)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "jwt-ro"}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["labs_visible_count"] == 0
    assert r.discovery["partial"] is False


def test_cml_payload_malformado_html() -> None:
    req = httpx.Request("GET", "https://lab.example/api/v0/system_information")
    resp = httpx.Response(200, text="<html>gateway error</html>", request=req)

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        return resp

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": ""}, "tls", 2000, True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["partial"] is True
    assert r.discovery["controller_version"] is None
    assert r.discovery["controller_ready"] is None


def test_cml_sanitiza_authorization_jwt_em_discovery() -> None:
    """Corpo hostil ecoa Authorization/JWT — raw_redacted não pode vazar."""
    from netops_worker.devices.sanitize import sanitizar

    info = json.loads(
        (_FIXTURES / "cml_system_information_hostile_auth_echo.json").read_text(),
    )
    labs = json.loads((_FIXTURES / "cml_labs_hostile_auth_echo.json").read_text())
    token = _JWT_SINTETICO

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        if "system_information" in url:
            return _resposta(200, info)
        return _resposta(200, labs)

    with (
        patch("netops_worker.devices.cml._fingerprint_tls", return_value="tls"),
        patch("netops_worker.devices.cml.abrir_cliente", return_value=_cliente_mock(fake_get)),
    ):
        r = validar(
            "10.0.0.1",
            443,
            "api_token",
            {"token": token},
            "tls",
            2000,
            True,
        )

    assert r.verdict == "success"
    assert r.discovery is not None
    bruto = r.discovery.get("raw_redacted") or ""
    assert token not in bruto
    assert "Bearer " not in bruto
    assert "Authorization" not in bruto or "[redigido]" in bruto
    # Sanitizer unitário no mesmo corpo hostil.
    echo = sanitizar(json.dumps(info))
    assert token not in echo
    assert "Bearer " not in echo


def test_cml_controller_nao_e_iosxe_mesmo_com_lookalike() -> None:
    """Payload que imita show version IOS-XE não vira campos de nó."""
    bruto = json.loads((_FIXTURES / "cml_iosxe_lookalike_payload.json").read_text())
    d = _extrair_system_information(bruto)
    assert d["target_role"] == "cml_controller"
    assert d["reported_product"] == "cml"
    assert d["reported_vendor"] == "cisco"
    assert _CAMPOS_IOSXE.isdisjoint(d.keys())
    assert "R1-CML-NODE" not in json.dumps(d)
    assert "17.09.04a" not in json.dumps(d)
    assert "FCW0000LOOKALIKE" not in json.dumps(d)


def test_cml_zero_mutacao_regressao_fonte_e_all() -> None:
    """Contrato F1: só GET; __all__ e fontes sem verbos HTTP de escrita."""
    assert set(cml_client.__all__) == {
        "SYSTEM_INFORMATION",
        "LABS",
        "base_url",
        "get_system_information",
        "get_labs",
        "abrir_cliente",
    }
    src_client = Path(cml_client.__file__).read_text()
    src_cml = (
        Path(__file__).resolve().parents[1] / "netops_worker" / "devices" / "cml.py"
    ).read_text()
    for verbo in (
        ".post(",
        ".put(",
        ".patch(",
        ".delete(",
        'method="POST"',
        "method='POST'",
        'method="PUT"',
        'method="PATCH"',
        'method="DELETE"',
    ):
        assert verbo not in src_client, verbo
        assert verbo not in src_cml, verbo
    # Endpoints de mutação de lab/node não fazem parte do adapter F1.
    for path in ("/nodes/", "/lab_elements/", "/populate_lab_tiles"):
        assert path not in src_client
    assert cml_client.SYSTEM_INFORMATION == "/api/v0/system_information"
    assert cml_client.LABS == "/api/v0/labs"


def test_cml_get_labs_envia_bearer_somente_leitura() -> None:
    """get_labs monta Authorization Bearer; não há outro método HTTP."""
    capturados: list[dict[str, object]] = []

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        capturados.append({"url": url, "headers": kwargs.get("headers")})
        return _resposta(200, [])

    cliente = _cliente_mock(fake_get)
    resp = cml_client.get_labs("10.0.0.1", 443, _JWT_SINTETICO, 2.0, client=cliente)
    assert resp.status_code == 200
    assert len(capturados) == 1
    assert capturados[0]["url"] == "https://10.0.0.1:443/api/v0/labs"
    headers = capturados[0]["headers"]
    assert isinstance(headers, dict)
    assert headers["Authorization"] == f"Bearer {_JWT_SINTETICO}"
    # Superfície pública: só GETs nomeados.
    assert hasattr(cml_client, "get_system_information")
    assert hasattr(cml_client, "get_labs")
    assert not hasattr(cml_client, "post_labs")
    assert not hasattr(cml_client, "start_lab")
