"""Semântica comum: fingerprint TLS e gates anti-TOFU (Fase C / C2)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin, gate_tls
from netops_worker.devices.tls_identity import fingerprint_tls


def test_gate_tls_sem_pin_pending() -> None:
    r = gate_tls(None, "obs", rotulo="X")
    assert r == ("host_identity_pending", "fingerprint TLS X ainda não confirmado")


def test_gate_tls_divergente_untrusted() -> None:
    r = gate_tls("velho", "novo", rotulo="X")
    assert r is not None
    assert r[0] == "host_identity_untrusted"


def test_gate_tls_pin_sem_observacao_fail_closed() -> None:
    r = gate_tls("pin", None, rotulo="X")
    assert r is not None
    assert r[0] == "host_identity_pending"
    assert "não observável" in r[1]


def test_gate_tls_ok() -> None:
    assert gate_tls("mesmo", "mesmo", rotulo="X") is None


def test_gate_ssh_sem_pin() -> None:
    pendente = gate_ssh_sem_pin(None, rotulo="Y")
    assert pendente is not None
    assert pendente[0] == "host_identity_pending"
    assert gate_ssh_sem_pin("fp", rotulo="Y") is None


def test_fingerprint_tls_sucesso() -> None:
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
        fp = fingerprint_tls("10.0.0.1", 443)
    assert fp is not None
    assert len(fp) == 64


def test_fingerprint_tls_falha() -> None:
    with patch("socket.create_connection", side_effect=OSError("down")):
        assert fingerprint_tls("10.0.0.1", 443) is None


def test_aliases_plataformas_apontam_para_comum() -> None:
    from netops_worker.devices import cml, fortios, routeros
    from netops_worker.devices.tls_identity import fingerprint_tls as comum

    assert cml._fingerprint_tls is comum
    assert fortios._fingerprint_tls is comum
    assert routeros._fingerprint_tls is comum
