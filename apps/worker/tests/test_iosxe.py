"""Testes F1 IOS-XE nó (SC-CML-R) — fail-closed, anti-TOFU, sem mutação, ≠ controller CML."""

from __future__ import annotations

import inspect
from pathlib import Path
from unittest.mock import MagicMock, patch

import netops_worker.devices.iosxe as iosxe_mod
from netops_worker.devices.iosxe import RO_DISCOVERY_COMMAND, validar
from netops_worker.devices.validate import PedidoValidacao, executar

# JWT sintético — formato tipico; nunca deve autenticar o nó via api_token.
_JWT_CONTROLLER_LOOKALIKE = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
    "eyJzdWIiOiJjbWwtcnVudGltZSJ9."
    "dGVzdC1zaWduYXR1cmUtZmFrZQ"
)

_SRC = Path(iosxe_mod.__file__).read_text(encoding="utf-8")


def _cliente_show_version(saida: bytes, exit_code: int = 0) -> MagicMock:
    cliente = MagicMock()
    stdout = MagicMock()
    stdout.read.return_value = saida
    stdout.channel.recv_exit_status.return_value = exit_code
    stderr = MagicMock()
    stderr.read.return_value = b""
    cliente.exec_command.return_value = (None, stdout, stderr)
    return cliente


# —— Separação controller CML ≠ nó IOS-XE ——


def test_iosxe_nao_importa_cml_nem_httpx() -> None:
    """Nó SSH não reutiliza adapter/JWT do controller."""
    assert iosxe_mod.__name__.endswith(".iosxe")
    src_imports = [
        line
        for line in _SRC.splitlines()
        if line.strip().startswith(("import ", "from "))
    ]
    joined = "\n".join(src_imports)
    assert "cml" not in joined.lower()
    assert "httpx" not in joined.lower()
    assert "jwt" not in joined.lower()


def test_iosxe_discovery_target_role_e_no_nao_controller() -> None:
    cliente = _cliente_show_version(
        b"Cisco IOS XE Software, Version 17.9.1\nhostname r1\nprocessor board id SN1\n",
    )
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(cliente, "fp-ok", None),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-ok", 5000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["target_role"] == "iosxe_node"
    assert r.discovery["target_role"] != "cml_controller"
    assert r.observed_fingerprint_kind == "ssh"


# —— Alias / método: sem fallback JWT do controller ——


def test_api_token_jwt_controller_method_incompatible() -> None:
    """JWT / api_token do controller CML não autentica o nó."""
    with patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh:
        r = validar(
            "10.0.0.1",
            22,
            "api_token",
            {"token": _JWT_CONTROLLER_LOOKALIKE},
            "fp-qualquer",
            1000,
            True,
        )
    assert r.verdict == "method_incompatible"
    assert r.discovery is None
    assert r.observed_fingerprint is None
    mock_ssh.assert_not_called()


def test_api_token_sem_pin_ainda_method_incompatible() -> None:
    """Precedência: método incompatível antes de host_identity_pending."""
    with patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh:
        r = validar(
            "10.0.0.1", 22, "api_token", {"token": "x"}, None, 1000, False,
        )
    assert r.verdict == "method_incompatible"
    mock_ssh.assert_not_called()


def test_executar_iosxe_api_token_via_pedido() -> None:
    r = executar(
        PedidoValidacao(
            device_id="00000000-0000-0000-0000-000000000001",
            platform_id="ios-xe",
            address="10.0.0.1",
            port=22,
            auth_method="api_token",
            secret={"token": _JWT_CONTROLLER_LOOKALIKE},
            fixed_addresses=["10.0.0.1"],
            known_host_fingerprint="fp",
            include_discovery=False,
            timeout_ms=1000,
        ),
    )
    assert r.verdict == "method_incompatible"


# —— Anti-TOFU / pin SSH ——


def test_sem_pin_host_identity_pending_nao_autentica() -> None:
    with (
        patch("netops_worker.devices.iosxe.fingerprint_ssh", return_value="ssh-obs"),
        patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh,
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "segredo"}, None, 1000, True,
        )
    assert r.verdict == "host_identity_pending"
    assert r.observed_fingerprint == "ssh-obs"
    assert r.observed_fingerprint_kind == "ssh"
    assert r.discovery is None
    assert "fingerprint" in (r.sanitized_error or "").lower()
    mock_ssh.assert_not_called()


def test_ssh_key_sem_pin_host_identity_pending() -> None:
    with (
        patch("netops_worker.devices.iosxe.fingerprint_ssh", return_value=None),
        patch("netops_worker.devices.iosxe.conectar_ssh") as mock_ssh,
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_key", {"private_key": "k"}, None, 1000, False,
        )
    assert r.verdict == "host_identity_pending"
    mock_ssh.assert_not_called()


def test_fp_divergente_host_identity_untrusted() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp-novo", "host_identity_untrusted"),
    ) as mock_ssh:
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "x"}, "fp-antigo", 1000, True,
        )
    assert r.verdict == "host_identity_untrusted"
    assert r.observed_fingerprint == "fp-novo"
    assert r.discovery is None
    mock_ssh.assert_called_once()


# —— Auth RO recusada / discovery parcial ——


def test_auth_ro_recusada() -> None:
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(None, "fp", "auth_failure"),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "errada"}, "fp", 1000, False,
        )
    assert r.verdict == "auth_failure"
    assert r.discovery is None


def test_insufficient_authorization_show_version() -> None:
    cliente = _cliente_show_version(b"", exit_code=1)
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(cliente, "fp-ok", None),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp-ok", 5000, True,
        )
    assert r.verdict == "insufficient_authorization"
    assert r.discovery is None


def test_discovery_parcial_excecao() -> None:
    cliente = MagicMock()
    cliente.exec_command.side_effect = RuntimeError("broken pipe")
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(cliente, "fp", None),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_discovery_parcial_stdout_vazio() -> None:
    cliente = _cliente_show_version(b"   \n")
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(cliente, "fp", None),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "fp", 2000, True,
        )
    assert r.verdict == "success"
    assert r.discovery == {"partial": True}


def test_success_discovery_usa_apenas_show_version() -> None:
    cliente = _cliente_show_version(
        b"Cisco IOS XE Software, Version 17.12.1\n"
        b"hostname lab-r1\n"
        b"Processor board ID FCWTEST001\n",
    )
    with patch(
        "netops_worker.devices.iosxe.conectar_ssh",
        return_value=(cliente, "sha256-pin", None),
    ):
        r = validar(
            "10.0.0.1", 22, "ssh_password", {"password": "ok"}, "sha256-pin", 5000, True,
        )
    assert r.verdict == "success"
    assert r.discovery is not None
    assert r.discovery["reported_hostname"] == "lab-r1"
    assert r.discovery["os_version"]
    assert r.discovery["partial"] is False
    cliente.exec_command.assert_called_once()
    args, kwargs = cliente.exec_command.call_args
    assert args[0] == RO_DISCOVERY_COMMAND
    assert args[0] == "show version"


# —— Mutação recusada (contrato de fonte) ——


def test_fonte_somente_leitura_sem_mutacao() -> None:
    """Regressão: iosxe.py não pode emitir configure/enable/write/reload."""
    assert RO_DISCOVERY_COMMAND == "show version"
    assert f'"{RO_DISCOVERY_COMMAND}"' in _SRC or f"'{RO_DISCOVERY_COMMAND}'" in _SRC
    # Constante referenciada no exec_command — não string solta de mutação.
    assert "RO_DISCOVERY_COMMAND" in _SRC
    proibidos = (
        "configure terminal",
        "configure\n",
        "conf t",
        "enable\n",
        "write memory",
        "wr mem",
        "copy running",
        "reload",
        "delete flash",
        "request platform",
    )
    lower = _SRC.lower()
    for p in proibidos:
        assert p not in lower, p
    # Sem HTTP mutator / Bearer do controller.
    for verbo in (".post(", ".put(", ".patch(", ".delete(", "Bearer ", "Authorization"):
        assert verbo not in _SRC


def test_superficie_publica_sem_write() -> None:
    publicos = [
        nome
        for nome, obj in inspect.getmembers(iosxe_mod)
        if inspect.isfunction(obj) and obj.__module__ == iosxe_mod.__name__
    ]
    assert "validar" in publicos
    for nome in publicos:
        assert not any(
            p in nome.lower()
            for p in ("write", "configure", "mutate", "enable", "commit")
        ), nome
