"""Testes FortiOS F1 RO — classificação, anti-TOFU, discovery e sanitização."""

from __future__ import annotations

import inspect
import json
import pathlib
import re
import ssl
from unittest.mock import MagicMock, patch

import httpx

import netops_worker.devices.fortios as fortios_mod
from netops_worker.devices.classify import classificar_excecao
from netops_worker.devices.fortios import (
    ResultadoFortios,
    _montar_discovery_api,
    _parse_monitor_status,
    validar,
)
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.validate import PedidoValidacao, executar

_FONTE_FORTIOS = pathlib.Path(fortios_mod.__file__).read_text()


def _codigo_sem_docs(texto: str) -> str:
    """Remove docstrings/comentários para distinguir mencionar de usar."""
    texto = re.sub(r'"""[\s\S]*?"""', "", texto)
    texto = re.sub(r"'''[\s\S]*?'''", "", texto)
    return "\n".join(
        linha for linha in texto.split("\n") if not linha.strip().startswith("#")
    )


def _resposta(status: int, corpo: object) -> httpx.Response:
    if isinstance(corpo, (dict, list)):
        texto = json.dumps(corpo)
    else:
        texto = str(corpo)
    req = httpx.Request("GET", "https://lab.example/api/v2/monitor/system/status")
    return httpx.Response(status, text=texto, request=req)


def _cliente_com(resposta: httpx.Response | BaseException) -> MagicMock:
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    if isinstance(resposta, BaseException):
        cliente.get.side_effect = resposta
    else:
        cliente.get.return_value = resposta
    return cliente


def _validar_api_ok(resposta: httpx.Response, *, discovery: bool = True) -> ResultadoFortios:
    cliente = _cliente_com(resposta)
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        return validar(
            "10.0.0.1",
            443,
            "api_token",
            {"token": "tok"},
            "tls",
            2000,
            discovery,
        )


# --- Parser: não inventa ---


def test_parse_monitor_status_completo_com_vdom() -> None:
    d = _parse_monitor_status(
        {
            "hostname": "fw1",
            "model": "FG-100F",
            "version": "v7.4.1",
            "serial": "SN1",
            "uptime": 100,
            "vdom": "root",
        },
    )
    assert d["reported_hostname"] == "fw1"
    assert d["vdom"] == "root"
    assert d["partial"] is False


def test_parse_monitor_status_sem_vdom_tolerante() -> None:
    d = _parse_monitor_status(
        {
            "hostname": "fw1",
            "model": "FG-100F",
            "version": "v7.4",
            "serial": "SN1",
            "uptime": 10,
        },
    )
    assert d["vdom"] is None
    assert d["partial"] is False


def test_parse_monitor_status_parcial() -> None:
    d = _parse_monitor_status({"hostname": "fw1", "vdom": "mgmt"})
    assert d["reported_hostname"] == "fw1"
    assert d["vdom"] == "mgmt"
    assert d["serial_number"] is None
    assert d["uptime_seconds"] is None
    assert d["partial"] is True


def test_parse_campos_ausentes_nao_inventa() -> None:
    d = _parse_monitor_status({})
    assert d["reported_hostname"] is None
    assert d["reported_model"] is None
    assert d["os_version"] is None
    assert d["serial_number"] is None
    assert d["vdom"] is None
    assert d["uptime_seconds"] is None
    assert d["interface_count"] is None
    assert d["partial"] is True
    # vendor é constante de plataforma — não vem do payload.
    assert d["reported_vendor"] == "fortinet"


def test_parse_strings_vazias_nao_inventa() -> None:
    d = _parse_monitor_status(
        {
            "hostname": "  ",
            "model": "",
            "version": "\t",
            "serial": "",
            "vdom": "   ",
            "uptime": "",
        },
    )
    assert d["reported_hostname"] is None
    assert d["reported_model"] is None
    assert d["os_version"] is None
    assert d["serial_number"] is None
    assert d["vdom"] is None
    assert d["uptime_seconds"] is None
    assert d["partial"] is True


def test_parse_payload_inesperado_tipos_compostos() -> None:
    d = _parse_monitor_status(
        {
            "hostname": {"nested": True},
            "model": ["FG"],
            "version": True,
            "serial": None,
            "uptime": {"secs": 9},
            "vdom": {"name": "root"},
        },
    )
    assert d["reported_hostname"] is None
    assert d["reported_model"] is None
    assert d["os_version"] is None
    assert d["serial_number"] is None
    assert d["vdom"] is None
    assert d["uptime_seconds"] is None
    assert d["partial"] is True


def test_parse_uptime_bool_nao_inventa() -> None:
    d = _parse_monitor_status(
        {
            "hostname": "fw1",
            "model": "FG",
            "version": "v7",
            "serial": "SN",
            "uptime": False,
        },
    )
    assert d["uptime_seconds"] is None
    assert d["partial"] is True


def test_montar_discovery_lista_results_nao_inventa() -> None:
    resp = _resposta(200, {"results": [{"hostname": "fw1"}]})
    d = _montar_discovery_api(resp)
    assert d["reported_hostname"] is None
    assert d["vdom"] is None
    assert d["partial"] is True


def test_montar_discovery_nao_json_parcial() -> None:
    req = httpx.Request("GET", "https://lab.example/api/v2/monitor/system/status")
    resp = httpx.Response(200, text="<html>broken</html>", request=req)
    d = _montar_discovery_api(resp)
    assert d["reported_hostname"] is None
    assert d["partial"] is True
    assert "Authorization" not in (d.get("raw_redacted") or "")


# --- Anti-TOFU / identidade ---


def test_anti_tofu_pending_sem_pin_nao_autentica() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls-obs"),
        patch("httpx.Client") as mock_client,
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "segredo"}, None, 1000, True)
    assert r.verdict == "host_identity_pending"
    assert r.discovery is None
    mock_client.assert_not_called()


def test_rotacao_cert_untrusted_nao_autentica() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="fp-novo"),
        patch("httpx.Client") as mock_client,
    ):
        r = validar(
            "10.0.0.1",
            443,
            "api_token",
            {"token": "segredo"},
            "fp-velho",
            1000,
            True,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.observed_fingerprint == "fp-novo"
    assert r.discovery is None
    mock_client.assert_not_called()


def test_fortios_pin_conhecido_fp_nao_observavel_fail_closed() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value=None),
        patch("httpx.Client") as mock_client,
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "segredo"}, "fp-conhecido", 1000, True)
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint is None
    mock_client.assert_not_called()


def test_fortios_ssh_sem_pin_pending() -> None:
    with (
        patch("netops_worker.devices.fortios.fingerprint_ssh", return_value="ssh-obs"),
        patch("netops_worker.devices.fortios.conectar_ssh") as mock_ssh,
    ):
        r = validar(
            "10.0.0.1",
            22,
            "ssh_password",
            {"username": "a", "password": "b"},
            None,
            1000,
            False,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "ssh-obs"
    assert r.observed_fingerprint_kind == "ssh"
    mock_ssh.assert_not_called()


def test_fortios_ssh_key_sem_pin_pending() -> None:
    with (
        patch("netops_worker.devices.fortios.fingerprint_ssh", return_value=None),
        patch("netops_worker.devices.fortios.conectar_ssh") as mock_ssh,
    ):
        r = validar(
            "10.0.0.1",
            22,
            "ssh_key",
            {"username": "a", "private_key": "k"},
            None,
            1000,
            False,
        )
    assert r.verdict == "host_identity_pending"
    mock_ssh.assert_not_called()


# --- Classificação HTTP / transporte ---


def test_fortios_401_auth_failure() -> None:
    r = _validar_api_ok(_resposta(401, {"detail": "token inválido"}), discovery=False)
    assert r.verdict == "auth_failure"
    assert r.discovery is None


def test_fortios_403_insufficient() -> None:
    r = _validar_api_ok(_resposta(403, {"detail": "sem permissão"}), discovery=False)
    assert r.verdict == "insufficient_authorization"


def test_fortios_404_unreachable() -> None:
    r = _validar_api_ok(_resposta(404, {"detail": "not found"}), discovery=False)
    assert r.verdict == "unreachable"
    assert r.sanitized_error is not None
    assert "404" in r.sanitized_error


def test_fortios_500_unreachable() -> None:
    r = _validar_api_ok(_resposta(500, {"detail": "erro"}), discovery=False)
    assert r.verdict == "unreachable"
    assert r.sanitized_error is not None
    assert "500" in r.sanitized_error


def test_fortios_timeout() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=TimeoutError()),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "timeout"


def test_fortios_httpx_timeout() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=httpx.ReadTimeout("slow")),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "timeout"
    assert classificar_excecao(httpx.ReadTimeout("slow")) == "timeout"


def test_fortios_connect_timeout() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=httpx.ConnectTimeout("no route")),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "timeout"


def test_fortios_tls_or_cert_error() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=ssl.SSLError("handshake failed")),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "tls_or_cert_error"


def test_fortios_protocol_unavailable() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=ConnectionRefusedError("refused")),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "protocol_unavailable"


def test_fortios_connect_unreachable() -> None:
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", side_effect=httpx.ConnectError("network down")),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 1000, False)
    assert r.verdict == "unreachable"


def test_method_incompatible() -> None:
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


def test_endpoint_incompativel_so_monitor_status() -> None:
    """F1 RO só consulta monitor/system/status — nunca CMDB/policy/NAT."""
    chamadas: list[tuple[str, dict[str, object]]] = []

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        chamadas.append((url, kwargs))
        corpo = {
            "results": {
                "hostname": "fw1",
                "model": "FG",
                "version": "v7",
                "serial": "SN",
                "uptime": 1,
            },
        }
        return _resposta(200, corpo)

    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.side_effect = fake_get

    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 2000, False)

    assert r.verdict == "success"
    assert len(chamadas) == 1
    assert chamadas[0][0].endswith("/api/v2/monitor/system/status")
    assert "/cmdb/" not in chamadas[0][0]
    assert "firewall/policy" not in chamadas[0][0]
    cliente.post.assert_not_called()
    cliente.put.assert_not_called()
    cliente.patch.assert_not_called()
    cliente.delete.assert_not_called()


# --- Discovery + sanitização ---


def test_fortios_success_discovery_com_vdom_sem_authorization() -> None:
    token = "token-secreto-lab-xyz"  # noqa: S105 — valor efêmero de teste
    corpo = {
        "results": {
            "hostname": "fw1",
            "model": "FG-100F",
            "version": "v7.4",
            "serial": "SN1",
            "uptime": 10,
            "vdom": "root",
        },
    }
    # Corpo hostil: ecoa Authorization — sanitização deve eliminar.
    texto = json.dumps(
        {
            **corpo,
            "echo": f"Authorization: Bearer {token}",
            "hdr": {"Authorization": f"Bearer {token}"},
        },
    )
    resp = httpx.Response(
        200,
        text=texto,
        request=httpx.Request("GET", "https://lab.example/api/v2/monitor/system/status"),
    )
    r = _validar_api_ok(resp, discovery=True)

    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["vdom"] == "root"
    assert r.discovery["reported_hostname"] == "fw1"
    assert r.discovery["partial"] is False
    bruto = r.discovery.get("raw_redacted") or ""
    assert "Authorization" not in bruto
    assert "Bearer " not in bruto
    assert token not in bruto
    assert token not in json.dumps(r.discovery)


def test_fortios_discovery_sem_vdom() -> None:
    corpo = {
        "results": {
            "hostname": "fw1",
            "model": "FG-100F",
            "version": "v7.4",
            "serial": "SN1",
            "uptime": 10,
        },
    }
    r = _validar_api_ok(_resposta(200, corpo), discovery=True)
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["vdom"] is None
    assert r.discovery["partial"] is False


def test_fortios_discovery_monitor_parcial() -> None:
    corpo = {"results": {"hostname": "fw-lab-parcial", "vdom": "root"}}
    r = _validar_api_ok(_resposta(200, corpo), discovery=True)
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["reported_hostname"] == "fw-lab-parcial"
    assert r.discovery["vdom"] == "root"
    assert r.discovery["serial_number"] is None
    assert r.discovery["partial"] is True


def test_fortios_discovery_payload_inesperado() -> None:
    corpo = {
        "results": {
            "hostname": {"nested": True},
            "model": ["x"],
            "vdom": {"name": "root"},
            "uptime": False,
        },
    }
    r = _validar_api_ok(_resposta(200, corpo), discovery=True)
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["reported_hostname"] is None
    assert r.discovery["vdom"] is None
    assert r.discovery["partial"] is True


def test_sanitizar_authorization_json() -> None:
    bruto = '{"Authorization": "Bearer segredo-xyz", "ok": true}'
    saida = sanitizar(bruto)
    assert "segredo-xyz" not in saida
    assert "Authorization" not in saida or "[redigido]" in saida


def test_executar_plataforma_fortios() -> None:
    fake = ResultadoFortios(
        verdict="success",
        duration_ms=1,
        sanitized_error=None,
        observed_fingerprint="tls",
        observed_fingerprint_kind="tls",
        discovery={"reported_hostname": "fw1", "vdom": "root", "partial": False},
    )
    with patch("netops_worker.devices.validate.validar_fortios", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="fortios",
                address="10.0.0.1",
                port=443,
                auth_method="api_token",
                secret={"token": "tok"},
                fixed_addresses=["10.0.0.1"],
                known_host_fingerprint="tls",
                include_discovery=True,
                timeout_ms=2000,
            ),
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["vdom"] == "root"


# --- Ausência de write (F1 RO ≠ F2) ---


def test_fortios_somente_leitura_sem_write_cmdb_policy_nat_vdom() -> None:
    """Regressão: conector F1 não pode chamar mutação CMDB/policy/NAT/VDOM."""
    codigo = _codigo_sem_docs(_FONTE_FORTIOS).lower()

    for trecho in (
        "/api/v2/cmdb",
        "firewall/policy",
        "firewall/ippool",
        "firewall/vip",
        "system/vdom",
        "client.post",
        "client.put",
        "client.patch",
        "client.delete",
        ".post(",
        ".put(",
        ".patch(",
        ".delete(",
    ):
        assert trecho not in codigo, f"write/mutação proibida no F1 RO: {trecho}"

    assert "/api/v2/monitor/system/status" in codigo

    publicos = [
        nome
        for nome, obj in inspect.getmembers(fortios_mod)
        if inspect.isfunction(obj) and obj.__module__ == fortios_mod.__name__
    ]
    for nome in publicos:
        assert not any(
            p in nome.lower()
            for p in ("create", "update", "delete", "write", "mutate", "post", "put", "patch")
        ), nome
    assert "validar" in publicos
