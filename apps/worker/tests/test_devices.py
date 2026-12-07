"""Testes de classificação, sanitização e validação de dispositivos (piso devices)."""

from __future__ import annotations

import ssl
from unittest.mock import MagicMock, patch

import httpx

from netops_worker.devices.classify import classificar_excecao
from netops_worker.devices.fortios import validar as validar_fortios
from netops_worker.devices.iosxe import validar as validar_iosxe
from netops_worker.devices.junos import validar as validar_junos
from netops_worker.devices.routeros import validar as validar_routeros
from netops_worker.devices.sanitize import mensagem_padrao, sanitizar
from netops_worker.devices.validate import PedidoValidacao, executar


def test_classificar_tls() -> None:
    assert classificar_excecao(ssl.SSLError("cert")) == "tls_or_cert_error"


def test_classificar_timeout() -> None:
    assert classificar_excecao(TimeoutError()) == "timeout"


def test_classificar_timeout_texto() -> None:
    assert classificar_excecao(OSError("connection timed out")) == "timeout"


def test_classificar_recusado() -> None:
    assert classificar_excecao(ConnectionRefusedError()) == "protocol_unavailable"


def test_classificar_oserror() -> None:
    assert classificar_excecao(OSError("network unreachable")) == "unreachable"


def test_classificar_certificado_por_texto() -> None:
    assert classificar_excecao(RuntimeError("TLS certificate verify failed")) == "tls_or_cert_error"


def test_sanitizar_mascara_senha() -> None:
    saida = sanitizar("password 7 abc123")
    assert "abc123" not in saida
    assert "[redigido]" in saida


def test_sanitizar_bearer_e_chave() -> None:
    bruto = (
        "Authorization: Bearer segredo-xyz\n"
        "-----BEGIN PRIVATE KEY-----\nAAA\n-----END PRIVATE KEY-----"
    )
    saida = sanitizar(bruto)
    assert "segredo-xyz" not in saida
    assert "AAA" not in saida


def test_sanitizar_basic_auth_header() -> None:
    # B-034: Basic Auth não pode vazar em erro sanitizado do worker.
    bruto = "Authorization: Basic cm8tbGFiOnNlbmhhLXNpbnRldGljYS0xMg=="
    saida = sanitizar(bruto)
    assert "cm8tbGFi" not in saida
    assert "Basic" not in saida or "[redigido]" in saida
    assert "senha-sintetica" not in saida


def test_mensagem_padrao() -> None:
    assert "auth_failure" in mensagem_padrao("auth_failure")


def test_plataforma_desconhecida() -> None:
    r = executar(
        PedidoValidacao(
            device_id="00000000-0000-0000-0000-000000000001",
            platform_id="pan-os",
            address="10.0.0.1",
            port=22,
            auth_method="ssh_password",
            secret={"password": "x"},
            fixed_addresses=["10.0.0.1"],
            known_host_fingerprint=None,
            include_discovery=False,
            timeout_ms=1000,
        ),
    )
    assert r.verdict == "method_incompatible"


def test_endereco_fora_da_faixa() -> None:
    r = executar(
        PedidoValidacao(
            device_id="00000000-0000-0000-0000-000000000001",
            platform_id="ios-xe",
            address="10.0.0.99",
            port=22,
            auth_method="ssh_password",
            secret={"password": "x"},
            fixed_addresses=["10.0.0.1"],
            known_host_fingerprint=None,
            include_discovery=False,
            timeout_ms=1000,
        ),
    )
    assert r.verdict == "target_out_of_range"


def test_endereco_hostname_fora_da_lista() -> None:
    r = executar(
        PedidoValidacao(
            device_id="00000000-0000-0000-0000-000000000001",
            platform_id="ios-xe",
            address="sw.lab",
            port=22,
            auth_method="ssh_password",
            secret={"password": "x"},
            fixed_addresses=["10.0.0.1"],
            known_host_fingerprint=None,
            include_discovery=False,
            timeout_ms=1000,
        ),
    )
    assert r.verdict == "target_out_of_range"


def test_iosxe_method_incompatible() -> None:
    r = validar_iosxe("10.0.0.1", 22, "api_token", {"token": "x"}, None, 1000, False)
    assert r.verdict == "method_incompatible"


def test_iosxe_host_identity_untrusted() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp-novo", "host_identity_untrusted"),
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-antigo", 1000, False,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.observed_fingerprint == "fp-novo"


def test_iosxe_sem_pin_host_identity_pending_anti_tofu() -> None:
    """Sem fingerprint conhecido: não autentica (anti-TOFU); observa FP SSH."""
    with (
        patch("netops_worker.devices.iosxe.fingerprint_ssh", return_value="ssh-obs"),
        patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh,
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 1000, False,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "ssh-obs"
    assert r.observed_fingerprint_kind == "ssh"
    assert r.discovery is None
    mock_ssh.assert_not_called()


def test_iosxe_ssh_key_sem_pin_host_identity_pending() -> None:
    with (
        patch("netops_worker.devices.iosxe.fingerprint_ssh", return_value=None),
        patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh,
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_key", {"private_key": "k"}, None, 1000, False,
        )
    assert r.verdict == "host_identity_pending"
    mock_ssh.assert_not_called()


def test_iosxe_auth_failure() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp", "auth_failure"),
    ):
        r = validar_iosxe("10.0.0.1", 22, "ssh_password", {"password": "errada"}, "fp", 1000, False)
    assert r.verdict == "auth_failure"


def test_iosxe_success_com_descoberta() -> None:
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = (
        b"Cisco IOS XE Software, Version 17.9.1\nhostname core-sw\nprocessor board id ABC123\n"
    )
    stdout.channel.recv_exit_status.return_value = 0
    stderr = MagicMock()
    stderr.read.return_value = b""
    cliente.exec_command.return_value = (None, stdout, stderr)
    with (
        patch("netops_worker.devices.iosxe.conectar_ssh", return_value=(cliente, "fp-ok", None)),
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp-ok", 5000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_vendor") == "cisco"


def test_iosxe_insufficient_authorization() -> None:
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = b""
    stdout.channel.recv_exit_status.return_value = 1
    stderr = MagicMock()
    stderr.read.return_value = b"Permission denied"
    cliente.exec_command.return_value = (None, stdout, stderr)
    with (
        patch("netops_worker.devices.iosxe.conectar_ssh", return_value=(cliente, "fp-ok", None)),
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp-ok", 5000, True,
        )
    assert r.verdict == "insufficient_authorization"


def test_fortios_host_identity() -> None:
    with patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls-novo"):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "x"}, "tls-velho", 1000, False)
    assert r.verdict == "host_identity_untrusted"


def test_fortios_api_auth_failure() -> None:
    resp = MagicMock()
    resp.status_code = 401
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "bad"}, "tls", 2000, False)
    assert r.verdict == "auth_failure"


def test_fortios_api_insufficient() -> None:
    resp = MagicMock()
    resp.status_code = 403
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 2000, False)
    assert r.verdict == "insufficient_authorization"


def test_fortios_api_success() -> None:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "results": {
            "hostname": "fw1",
            "model": "FG-100F",
            "version": "v7.4",
            "serial": "SN1",
            "uptime": 10,
        },
    }
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 2000, True)
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_hostname") == "fw1"


def test_fortios_api_unreachable_status() -> None:
    resp = MagicMock()
    resp.status_code = 500
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 2000, False)
    assert r.verdict == "unreachable"


def test_fortios_api_excecao() -> None:
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.side_effect = httpx.ConnectError("down")
    with (
        patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "tok"}, "tls", 2000, False)
    assert r.verdict in {"unreachable", "timeout", "protocol_unavailable"}


def test_fortios_api_host_identity_pending() -> None:
    with patch("netops_worker.devices.fortios._fingerprint_tls", return_value="tls-obs"):
        r = validar_fortios("10.0.0.1", 443, "api_token", {"token": "tok"}, None, 1000, False)
    assert r.verdict == "host_identity_pending"


def test_fortios_method_incompatible() -> None:
    r = validar_fortios(
        "10.0.0.1",
        443,
        "https_basic",
        {"username": "a", "password": "b"},
        "tls",
        1000,
        False,
    )
    assert r.verdict == "method_incompatible"


def test_fortios_discovery_parcial_sem_campos() -> None:
    from netops_worker.devices.fortios import _parse_monitor_status

    d = _parse_monitor_status({"hostname": "fw1"})
    assert d["reported_hostname"] == "fw1"
    assert d["serial_number"] is None
    assert d["partial"] is True


def test_executar_iosxe_delega() -> None:
    fake = MagicMock()
    fake.verdict = "success"
    fake.duration_ms = 10
    fake.sanitized_error = None
    fake.observed_fingerprint = "fp"
    fake.observed_fingerprint_kind = "ssh"
    fake.discovery = None
    with patch("netops_worker.devices.validate.validar_iosxe", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="ios-xe",
                address="10.0.0.1",
                port=22,
                auth_method="ssh_password",
                secret={"password": "x"},
                fixed_addresses=[],
                known_host_fingerprint="fp",
                include_discovery=False,
                timeout_ms=1000,
            ),
        )
    assert r.verdict == "success"


def test_executar_fortios_preenche_mensagem() -> None:
    fake = MagicMock()
    fake.verdict = "auth_failure"
    fake.duration_ms = 5
    fake.sanitized_error = None
    fake.observed_fingerprint = None
    fake.observed_fingerprint_kind = None
    fake.discovery = None
    with patch("netops_worker.devices.validate.validar_fortios", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="fortios",
                address="10.0.0.1",
                port=443,
                auth_method="https_basic",
                secret={"username": "ro", "password": "x"},
                fixed_addresses=[],
                known_host_fingerprint=None,
                include_discovery=False,
                timeout_ms=1000,
            ),
        )
    assert r.verdict == "auth_failure"
    assert r.sanitized_error is not None


def test_fingerprint_ssh_sucesso() -> None:
    import hashlib

    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.asbytes.return_value = b"host-key-material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
    ):
        fp = ssh_trusted.fingerprint_ssh("10.0.0.1", 22, 1.0)
    assert fp == hashlib.sha256(b"host-key-material").hexdigest()


def test_fingerprint_ssh_falha() -> None:
    from netops_worker.devices import ssh_trusted

    with patch("socket.create_connection", side_effect=OSError("down")):
        assert ssh_trusted.fingerprint_ssh("10.0.0.1", 22, 1.0) is None


def test_obter_chave_remota_oserror() -> None:
    from netops_worker.devices import ssh_trusted

    with patch("socket.create_connection", side_effect=OSError("refused")):
        assert ssh_trusted.obter_chave_remota("10.0.0.1", 22, 1.0) is None


def test_obter_chave_remota_transport_exception() -> None:
    from netops_worker.devices import ssh_trusted

    transport = MagicMock()
    transport.start_client.side_effect = RuntimeError("handshake fail")
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
    ):
        assert ssh_trusted.obter_chave_remota("10.0.0.1", 22, 1.0) is None


def test_conectar_ssh_host_identity_untrusted() -> None:
    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material-novo"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
    ):
        c, fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-antigo", 3.0,
        )
    assert c is None
    assert fp is not None
    assert fp != "fp-antigo"
    assert erro == "host_identity_untrusted"


def test_conectar_ssh_unreachable_quando_sem_chave() -> None:
    from netops_worker.devices import ssh_trusted

    with patch.object(ssh_trusted, "obter_chave_remota", return_value=None):
        c, fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
        )
    assert c is None
    assert fp is None
    assert erro == "unreachable"


def test_conectar_ssh_excecoes_classificadas() -> None:
    import paramiko

    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave

    casos: list[tuple[BaseException, str]] = [
        (TimeoutError("slow"), "timeout"),
        (ConnectionRefusedError("refused"), "protocol_unavailable"),
        (OSError("network unreachable"), "unreachable"),
        (RuntimeError("weird"), "unreachable"),
    ]
    for exc, esperado in casos:
        cliente = MagicMock()
        cliente.connect.side_effect = exc
        with (
            patch("socket.create_connection", return_value=MagicMock()),
            patch("paramiko.Transport", return_value=transport),
            patch("paramiko.SSHClient", return_value=cliente),
        ):
            _c, _fp, erro = ssh_trusted.conectar_ssh(
                "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
            )
        assert erro == esperado, f"{type(exc).__name__} -> {erro}"

    cliente_auth = MagicMock()
    cliente_auth.connect.side_effect = paramiko.AuthenticationException("bad password")
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
        patch("paramiko.SSHClient", return_value=cliente_auth),
    ):
        _c, _fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
        )
    assert erro == "auth_failure"


def test_iosxe_cliente_none_sem_erro() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp", None),
    ):
        r = validar_iosxe("10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp", 1000, False)
    assert r.verdict == "unreachable"
    assert r.observed_fingerprint == "fp"


def test_fingerprint_tls_sucesso() -> None:
    from netops_worker.devices.fortios import _fingerprint_tls

    sock = MagicMock()
    tls = MagicMock()
    tls.getpeercert.return_value = b"\x01\x02\x03"
    tls.__enter__ = MagicMock(return_value=tls)
    tls.__exit__ = MagicMock(return_value=False)
    ctx = MagicMock()
    ctx.wrap_socket.return_value = tls
    with (
        patch("socket.create_connection", return_value=sock),
        patch("ssl.create_default_context", return_value=ctx),
    ):
        # create_connection used as context manager in code? No - `with socket.create_connection`
        sock.__enter__ = MagicMock(return_value=sock)
        sock.__exit__ = MagicMock(return_value=False)
        fp = _fingerprint_tls("10.0.0.1", 443)
    assert fp is not None


def test_fingerprint_tls_falha() -> None:
    from netops_worker.devices.fortios import _fingerprint_tls

    with patch("socket.create_connection", side_effect=OSError("down")):
        assert _fingerprint_tls("10.0.0.1", 443) is None


def test_iosxe_ssh_key_e_excecao_generica() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp", "timeout"),
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_key", {"private_key": "-----"}, "fp", 1000, False,
        )
    assert r.verdict == "timeout"


def test_iosxe_descoberta_parcial() -> None:
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    cliente = MagicMock()
    cliente.exec_command.side_effect = RuntimeError("broken pipe")
    with (
        patch("netops_worker.devices.iosxe.conectar_ssh", return_value=(cliente, "fp", None)),
    ):
        r = validar_iosxe(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_fortios_ssh_success_descoberta() -> None:
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = (
        b"Hostname: fw-lab\nVersion: FortiGate-100F v7.4\nSerial-Number: SN99\n"
    )
    cliente.exec_command.return_value = (None, stdout, MagicMock())
    with (
        patch("netops_worker.devices.fortios.conectar_ssh", return_value=(cliente, "ssh-fp", None)),
    ):
        r = validar_fortios(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "ssh-fp", 3000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_hostname") == "fw-lab"
    assert r.observed_fingerprint_kind == "ssh"


def test_fortios_ssh_auth_failure() -> None:
    with patch(
        "netops_worker.devices.fortios.conectar_ssh",
        return_value=(None, "ssh-fp", "auth_failure"),
    ):
        r = validar_fortios(
            "10.0.0.1", 22, "ssh_password", {"password": "bad"}, "ssh-fp", 2000, False,
        )
    assert r.verdict == "auth_failure"


def test_fortios_ssh_key_timeout() -> None:
    with patch(
        "netops_worker.devices.fortios.conectar_ssh",
        return_value=(None, "ssh-fp", "timeout"),
    ):
        r = validar_fortios(
            "10.0.0.1", 22, "ssh_key", {"private_key": "k"}, "ssh-fp", 2000, False,
        )
    assert r.verdict == "timeout"


def test_fortios_ssh_descoberta_parcial() -> None:
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    cliente = MagicMock()
    cliente.exec_command.side_effect = RuntimeError("x")
    with (
        patch("netops_worker.devices.fortios.conectar_ssh", return_value=(cliente, "ssh-fp", None)),
    ):
        r = validar_fortios(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "ssh-fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_fortios_extrair_sem_chave() -> None:
    from netops_worker.devices.fortios import _extrair

    assert _extrair("sem nada", "Hostname:") is None
    assert _extrair("Hostname: x", "Hostname:") == "x"


def test_junos_method_incompatible() -> None:
    r = validar_junos("10.0.0.1", 22, "api_token", {"token": "x"}, None, 1000, False)
    assert r.verdict == "method_incompatible"


def test_junos_sem_pin_host_identity_pending_anti_tofu() -> None:
    """Sem fingerprint conhecido: não autentica (anti-TOFU); observa FP SSH."""
    with (
        patch("netops_worker.devices.junos.fingerprint_ssh", return_value="ssh-obs"),
        patch("netops_worker.devices.junos.conectar_ssh") as mock_ssh,
    ):
        r = validar_junos(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 1000, True,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "ssh-obs"
    assert r.observed_fingerprint_kind == "ssh"
    assert r.discovery is None
    assert "fingerprint" in (r.sanitized_error or "").lower()
    mock_ssh.assert_not_called()


def test_junos_ssh_key_sem_pin_host_identity_pending() -> None:
    with (
        patch("netops_worker.devices.junos.fingerprint_ssh", return_value=None),
        patch("netops_worker.devices.junos.conectar_ssh") as mock_ssh,
    ):
        r = validar_junos(
            "10.0.0.1", 22, "ssh_key", {"private_key": "k"}, None, 1000, False,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint is None
    mock_ssh.assert_not_called()


def test_junos_host_identity_untrusted() -> None:
    with patch(
        "netops_worker.devices.junos.conectar_ssh",
        return_value=(None, "fp-novo", "host_identity_untrusted"),
    ) as mock_ssh:
        r = validar_junos(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-antigo", 1000, False,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.observed_fingerprint == "fp-novo"
    assert r.discovery is None
    mock_ssh.assert_called_once()


def test_junos_success_com_descoberta() -> None:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = (
        b"Hostname: sim-junos\nModel: vMX\nJUNOS Base OS boot [23.4R1.9]\n"
        b"Serial number: JN123\n"
    )
    stdout.channel.recv_exit_status.return_value = 0
    stderr = MagicMock()
    stderr.read.return_value = b""
    cliente.exec_command.return_value = (None, stdout, stderr)
    with patch(
        "netops_worker.devices.junos.conectar_ssh",
        return_value=(cliente, "fp-ok", None),
    ):
        r = validar_junos(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp-ok", 5000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_vendor") == "juniper"


def test_junos_descoberta_parcial() -> None:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = b""
    stdout.channel.recv_exit_status.return_value = 0
    cliente.exec_command.return_value = (None, stdout, MagicMock())
    with patch(
        "netops_worker.devices.junos.conectar_ssh",
        return_value=(cliente, "fp", None),
    ):
        r = validar_junos("10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True)
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_junos_insufficient_authorization() -> None:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = b""
    stdout.channel.recv_exit_status.return_value = 1
    cliente.exec_command.return_value = (None, stdout, MagicMock())
    with patch(
        "netops_worker.devices.junos.conectar_ssh",
        return_value=(cliente, "fp", None),
    ):
        r = validar_junos("10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 5000, True)
    assert r.verdict == "insufficient_authorization"



def test_routeros_api_token_method_incompatible() -> None:
    r = validar_routeros("10.0.0.1", 443, "api_token", {"token": "tok"}, None, 1000, False)
    assert r.verdict == "method_incompatible"


def test_routeros_api_success() -> None:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "platform": "MikroTik",
        "board-name": "RB4011",
        "version": "7.12",
        "serial-number": "SN1",
        "uptime": "3600",
    }
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, "tls", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_vendor") == "mikrotik"
    # B-034: Basic Auth via auth=, nunca Bearer.
    kwargs = cliente.get.call_args.kwargs
    assert kwargs.get("auth") == ("ro", "tok")
    headers = kwargs.get("headers") or {}
    assert "Authorization" not in headers
    assert "Bearer" not in str(cliente.get.call_args)


def test_routeros_ssh_success_descoberta() -> None:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = b"platform: MikroTik\nboard-name: RB4011\nversion: 7.12\n"
    stdout.channel.recv_exit_status.return_value = 0
    cliente.exec_command.return_value = (None, stdout, MagicMock())
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch("netops_worker.devices.routeros.conectar_ssh", return_value=(cliente, "fp", None)),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 3000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("reported_model") == "RB4011"


def test_routeros_ssh_descoberta_parcial() -> None:
    cliente = MagicMock()
    cliente.exec_command.side_effect = RuntimeError("pipe")
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch("netops_worker.devices.routeros.conectar_ssh", return_value=(cliente, "fp", None)),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_routeros_fingerprint_tls_sucesso() -> None:
    from netops_worker.devices.routeros import _fingerprint_tls

    sock = MagicMock()
    sock.__enter__ = MagicMock(return_value=sock)
    sock.__exit__ = MagicMock(return_value=False)
    tls = MagicMock()
    tls.getpeercert.return_value = b"\x01\x02\x03"
    tls.__enter__ = MagicMock(return_value=tls)
    tls.__exit__ = MagicMock(return_value=False)
    ctx = MagicMock()
    ctx.wrap_socket.return_value = tls
    with (
        patch("socket.create_connection", return_value=sock),
        patch("ssl.create_default_context", return_value=ctx),
    ):
        fp = _fingerprint_tls("10.0.0.1", 443)
    assert fp is not None


def test_routeros_fingerprint_tls_falha() -> None:
    from netops_worker.devices.routeros import _fingerprint_tls

    with patch("socket.create_connection", side_effect=OSError("down")):
        assert _fingerprint_tls("10.0.0.1", 443) is None


def test_routeros_fingerprint_tls_sem_der() -> None:
    from netops_worker.devices.routeros import _fingerprint_tls

    sock = MagicMock()
    sock.__enter__ = MagicMock(return_value=sock)
    sock.__exit__ = MagicMock(return_value=False)
    tls = MagicMock()
    tls.getpeercert.return_value = None
    tls.__enter__ = MagicMock(return_value=tls)
    tls.__exit__ = MagicMock(return_value=False)
    ctx = MagicMock()
    ctx.wrap_socket.return_value = tls
    with (
        patch("socket.create_connection", return_value=sock),
        patch("ssl.create_default_context", return_value=ctx),
    ):
        assert _fingerprint_tls("10.0.0.1", 443) is None


def test_routeros_api_host_identity_untrusted() -> None:
    with patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-novo"):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"},
            "tls-velho", 1000, False,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.sanitized_error is not None


def test_routeros_api_auth_failure() -> None:
    resp = MagicMock()
    resp.status_code = 401
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "bad"}, "tls", 2000, False,
        )
    assert r.verdict == "auth_failure"


def test_routeros_api_insufficient() -> None:
    resp = MagicMock()
    resp.status_code = 403
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, "tls", 2000, False,
        )
    assert r.verdict == "insufficient_authorization"


def test_routeros_api_unreachable_status() -> None:
    resp = MagicMock()
    resp.status_code = 500
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, "tls", 2000, False,
        )
    assert r.verdict == "unreachable"
    assert r.sanitized_error is not None


def test_routeros_api_excecao() -> None:
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.side_effect = httpx.ConnectError("down")
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, "tls", 2000, False,
        )
    assert r.verdict in {"unreachable", "timeout", "protocol_unavailable"}


def test_routeros_https_sem_pin_host_identity_pending_anti_tofu() -> None:
    """Paridade F1: sem pin TLS não autentica (antes dependia do remap na web)."""
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-obs"),
        patch("httpx.Client") as mock_client,
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, None, 1000, True,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "tls-obs"
    assert r.observed_fingerprint_kind == "tls"
    assert r.discovery is None
    mock_client.assert_not_called()


def test_routeros_ssh_sem_pin_host_identity_pending() -> None:
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="ssh-obs"),
        patch("netops_worker.devices.routeros.conectar_ssh") as mock_ssh,
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 1000, False,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "ssh-obs"
    mock_ssh.assert_not_called()


def test_routeros_api_lista_no_json() -> None:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = [{"board-name": "RB", "version": "7.1", "uptime": 10}]
    cliente = MagicMock()
    cliente.__enter__.return_value = cliente
    cliente.__exit__.return_value = False
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "tok"}, "tls", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery.get("uptime_seconds") == 10


def test_routeros_ssh_host_identity_precheck() -> None:
    with patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp-novo"):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-antigo", 1000, False,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.sanitized_error is not None


def test_routeros_ssh_erro_conectar() -> None:
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch(
            "netops_worker.devices.routeros.conectar_ssh",
            return_value=(None, "fp", "host_identity_untrusted"),
        ),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp", 1000, False,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.sanitized_error is not None


def test_routeros_ssh_auth_failure() -> None:
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch(
            "netops_worker.devices.routeros.conectar_ssh",
            return_value=(None, "fp", "auth_failure"),
        ),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "bad"}, "fp", 1000, False,
        )
    assert r.verdict == "auth_failure"
    assert r.sanitized_error is None


def test_routeros_ssh_cliente_none() -> None:
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch(
            "netops_worker.devices.routeros.conectar_ssh",
            return_value=(None, "fp", None),
        ),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 1000, False,
        )
    assert r.verdict == "unreachable"


def test_routeros_ssh_descoberta_exit_nonzero() -> None:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = b""
    stdout.channel.recv_exit_status.return_value = 1
    cliente.exec_command.return_value = (None, stdout, MagicMock())
    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="fp"),
        patch("netops_worker.devices.routeros.conectar_ssh", return_value=(cliente, "fp", None)),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_routeros_parse_resource_texto_pula_linhas() -> None:
    from netops_worker.devices.routeros import _parse_resource_texto

    d = _parse_resource_texto("sem-dois-pontos\nboard-name: CHR\nuptime: 99\n")
    assert d["reported_model"] == "CHR"
    assert d["uptime_seconds"] == 99




def test_routeros_parse_resource_rest_7x_serial_uptime() -> None:
    from netops_worker.devices.routeros import _parse_resource

    d = _parse_resource(
        {
            "board-name": "RB5009UG+S+",
            "version": "7.15.2 (stable)",
            "serial-number": "HFF09ABCD123",
            "uptime": "1w2d3h4m5s",
        },
    )
    assert d["serial_number"] == "HFF09ABCD123"
    assert d["uptime_seconds"] == 788_645
    assert d["partial"] is False


def test_routeros_parse_resource_serial_alternates_e_ausencia() -> None:
    from netops_worker.devices.routeros import _parse_resource

    d_serial = _parse_resource({"serial": "SN-FALLBACK", "uptime": "30s"})
    assert d_serial["serial_number"] == "SN-FALLBACK"
    assert d_serial["uptime_seconds"] == 30

    d_pref = _parse_resource(
        {"serial-number": "PRIMARY", "serial": "IGNORED", "uptime": "5d14h"},
    )
    assert d_pref["serial_number"] == "PRIMARY"
    assert d_pref["uptime_seconds"] == 482_400

    d_vazio = _parse_resource({"board-name": "CHR", "uptime": "45m"})
    assert d_vazio["serial_number"] is None
    assert d_vazio["uptime_seconds"] == 2_700


def test_routeros_parse_resource_texto_uptime_textual() -> None:
    from netops_worker.devices.routeros import _parse_resource_texto

    d = _parse_resource_texto(
        "board-name: hAP ax^3\nserial-number: TX123\nuptime: 3h2m1s\n",
    )
    assert d["serial_number"] == "TX123"
    assert d["uptime_seconds"] == 10_921

def test_routeros_uptime_segundos_variantes() -> None:
    from netops_worker.devices.routeros import _uptime_segundos

    assert _uptime_segundos(None) is None
    assert _uptime_segundos(12.5) == 12
    assert _uptime_segundos(7) == 7
    assert _uptime_segundos("42") == 42
    assert _uptime_segundos("1w2d") == 777_600
    assert _uptime_segundos("1w2d3h4m5s") == 788_645
    assert _uptime_segundos("5d14h") == 482_400
    assert _uptime_segundos("3h2m1s") == 10_921
    assert _uptime_segundos("45m") == 2_700
    assert _uptime_segundos("30s") == 30
    assert _uptime_segundos("") is None
    assert _uptime_segundos("1w2d extra") is None
    assert _uptime_segundos("n/a") is None


def test_executar_junos_delega() -> None:
    fake = MagicMock()
    fake.verdict = "success"
    fake.duration_ms = 10
    fake.sanitized_error = None
    fake.observed_fingerprint = "fp"
    fake.observed_fingerprint_kind = "ssh"
    fake.discovery = None
    with patch("netops_worker.devices.validate.validar_junos", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="junos",
                address="10.0.0.1",
                port=22,
                auth_method="ssh_password",
                secret={"password": "x"},
                fixed_addresses=[],
                known_host_fingerprint="fp",
                include_discovery=False,
                timeout_ms=1000,
            ),
        )
    assert r.verdict == "success"


def test_executar_routeros_delega() -> None:
    fake = MagicMock()
    fake.verdict = "success"
    fake.duration_ms = 10
    fake.sanitized_error = None
    fake.observed_fingerprint = "tls"
    fake.observed_fingerprint_kind = "tls"
    fake.discovery = {"partial": True}
    with patch("netops_worker.devices.validate.validar_routeros", return_value=fake):
        r = executar(
            PedidoValidacao(
                device_id="00000000-0000-0000-0000-000000000001",
                platform_id="routeros",
                address="10.0.0.1",
                port=443,
                auth_method="https_basic",
                secret={"username": "ro", "password": "x"},
                fixed_addresses=[],
                known_host_fingerprint=None,
                include_discovery=True,
                timeout_ms=1000,
            ),
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_ssh_trusted_reject_policy_sem_autoadd() -> None:
    from paramiko import AutoAddPolicy

    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave
    cliente = MagicMock()
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
        patch("paramiko.SSHClient", return_value=cliente),
        patch("paramiko.RSAKey.from_private_key", return_value=MagicMock()),
    ):
        c, _fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_key", {"private_key": "k"}, None, 5.0,
        )
    assert erro is None
    assert c is cliente
    policy_cls = cliente.set_missing_host_key_policy.call_args[0][0]
    assert policy_cls is not AutoAddPolicy
    cliente.get_host_keys.return_value.add.assert_called_once_with(
        "10.0.0.1", chave.get_name(), chave,
    )


def test_conectar_ssh_rotulo_host_porta_nao_padrao() -> None:
    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave
    cliente = MagicMock()
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
        patch("paramiko.SSHClient", return_value=cliente),
        patch("paramiko.RSAKey.from_private_key", return_value=MagicMock()),
    ):
        c, _fp, erro = ssh_trusted.conectar_ssh(
            "172.31.241.1", 22001, "ssh_key", {"private_key": "k"}, None, 5.0,
        )
    assert erro is None
    assert c is cliente
    cliente.get_host_keys.return_value.add.assert_called_once_with(
        "[172.31.241.1]:22001", chave.get_name(), chave,
    )


def test_conectar_ssh_auth_timeout_classificado() -> None:
    import paramiko

    from netops_worker.devices import ssh_trusted
    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave
    cliente = MagicMock()
    cliente.connect.side_effect = paramiko.AuthenticationException("Authentication timeout.")
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
        patch("paramiko.SSHClient", return_value=cliente),
    ):
        _c, _fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
        )
    assert erro == "timeout"


def test_obter_chave_remota_oserror_e_transport() -> None:
    from netops_worker.devices import ssh_trusted

    with patch("socket.create_connection", side_effect=OSError("down")):
        assert ssh_trusted.obter_chave_remota("10.0.0.1", 22, 1.0) is None

    sock = MagicMock()
    transport = MagicMock()
    transport.start_client.side_effect = RuntimeError("banner")
    with (
        patch("socket.create_connection", return_value=sock),
        patch("paramiko.Transport", return_value=transport),
    ):
        assert ssh_trusted.obter_chave_remota("10.0.0.1", 22, 1.0) is None


def test_conectar_ssh_host_identity_e_excecoes() -> None:
    import paramiko

    from netops_worker.devices import ssh_trusted

    chave = MagicMock()
    chave.get_name.return_value = "ssh-rsa"
    chave.asbytes.return_value = b"material"
    transport = MagicMock()
    transport.get_remote_server_key.return_value = chave

    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
    ):
        _c, fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "outro-fp", 3.0,
        )
    assert erro == "host_identity_untrusted"
    assert fp is not None

    cliente = MagicMock()
    cliente.connect.side_effect = paramiko.AuthenticationException("bad password")
    with (
        patch("socket.create_connection", return_value=MagicMock()),
        patch("paramiko.Transport", return_value=transport),
        patch("paramiko.SSHClient", return_value=cliente),
    ):
        _c, _fp, erro = ssh_trusted.conectar_ssh(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
        )
    assert erro == "auth_failure"

    for exc, esperado in (
        (TimeoutError("timed out"), "timeout"),
        (ConnectionRefusedError("refused"), "protocol_unavailable"),
        (OSError("route"), "unreachable"),
    ):
        cliente = MagicMock()
        cliente.connect.side_effect = exc
        with (
            patch("socket.create_connection", return_value=MagicMock()),
            patch("paramiko.Transport", return_value=transport),
            patch("paramiko.SSHClient", return_value=cliente),
        ):
            _c, _fp, erro = ssh_trusted.conectar_ssh(
                "10.0.0.1", 22, "ssh_password", {"password": "x"}, None, 3.0,
            )
        assert erro == esperado, exc


def test_routeros_api_ramos_e_ssh_erros() -> None:
    resp = MagicMock()
    resp.status_code = 401
    cliente = MagicMock()
    cliente.__enter__ = MagicMock(return_value=cliente)
    cliente.__exit__ = MagicMock(return_value=False)
    cliente.get.return_value = resp
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-fp"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "t"}, "tls-fp", 1000, False,
        )
        assert r.verdict == "auth_failure"

    resp.status_code = 403
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-fp"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "t"}, "tls-fp", 1000, False,
        )
        assert r.verdict == "insufficient_authorization"

    resp.status_code = 500
    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-fp"),
        patch("httpx.Client", return_value=cliente),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "t"}, "tls-fp", 1000, False,
        )
        assert r.verdict == "unreachable"

    with (
        patch("netops_worker.devices.routeros._fingerprint_tls", return_value="novo"),
    ):
        r = validar_routeros(
            "10.0.0.1", 443, "https_basic",
            {"username": "ro", "password": "t"}, "antigo", 1000, False,
        )
        assert r.verdict == "host_identity_untrusted"

    with patch("httpx.Client", side_effect=TimeoutError("timed out")):
        with patch("netops_worker.devices.routeros._fingerprint_tls", return_value="tls-fp"):
            r = validar_routeros(
                "10.0.0.1", 443, "https_basic",
                {"username": "ro", "password": "t"}, "tls-fp", 1000, False,
            )
            assert r.verdict == "timeout"

    with patch(
        "netops_worker.devices.routeros.fingerprint_ssh",
        return_value="ssh-fp",
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "outro", 1000, False,
        )
        assert r.verdict == "host_identity_untrusted"

    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="ssh-fp"),
        patch(
            "netops_worker.devices.routeros.conectar_ssh",
            return_value=(None, "ssh-fp", "auth_failure"),
        ),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "ssh-fp", 1000, False,
        )
        assert r.verdict == "auth_failure"

    with (
        patch("netops_worker.devices.routeros.fingerprint_ssh", return_value="ssh-fp"),
        patch(
            "netops_worker.devices.routeros.conectar_ssh",
            return_value=(None, "ssh-fp", None),
        ),
    ):
        r = validar_routeros(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "ssh-fp", 1000, False,
        )
        assert r.verdict == "unreachable"


def test_routeros_fingerprint_tls_e_uptime() -> None:
    from netops_worker.devices import routeros as ros

    assert ros._uptime_segundos(None) is None
    assert ros._uptime_segundos(12.5) == 12
    assert ros._uptime_segundos("99") == 99
    assert ros._uptime_segundos("1w2d") == 777_600

    with patch("socket.create_connection", side_effect=OSError("x")):
        assert ros._fingerprint_tls("10.0.0.1", 443) is None

    sock = MagicMock()
    sock.__enter__ = MagicMock(return_value=sock)
    sock.__exit__ = MagicMock(return_value=False)
    tls = MagicMock()
    tls.__enter__ = MagicMock(return_value=tls)
    tls.__exit__ = MagicMock(return_value=False)
    tls.getpeercert.return_value = b"\x01\x02"
    ctx = MagicMock()
    ctx.wrap_socket.return_value = tls
    with (
        patch("socket.create_connection", return_value=sock),
        patch("ssl.create_default_context", return_value=ctx),
    ):
        fp = ros._fingerprint_tls("10.0.0.1", 443)
        assert fp is not None and len(fp) == 64


def test_iosxe_cliente_none_unreachable() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp", None),
    ):
        r = validar_iosxe("10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp", 1000, False)
        assert r.verdict == "unreachable"


def test_descoberta_standalone_requer_sucesso() -> None:
    from netops_worker.devices.discover import (
        DescobertaIndisponivelError,
        PedidoDescoberta,
        executar,
    )

    with patch("netops_worker.devices.discover.executar_validacao") as mock:
        mock.return_value = MagicMock(
            verdict="auth_failure",
            sanitized_error="falha",
            discovery=None,
            duration_ms=1,
        )
        try:
            executar(
                PedidoDescoberta(
                    device_id="00000000-0000-0000-0000-000000000001",
                    platform_id="ios-xe",
                    address="10.0.0.1",
                    port=22,
                    auth_method="ssh_password",
                    secret={"password": "x"},
                    fixed_addresses=["10.0.0.1"],
                    known_host_fingerprint=None,
                    timeout_ms=1000,
                ),
            )
        except DescobertaIndisponivelError as e:
            assert e.verdict == "auth_failure"
        else:
            raise AssertionError("esperava DescobertaIndisponivelError")
