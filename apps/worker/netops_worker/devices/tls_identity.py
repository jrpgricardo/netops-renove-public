"""Fingerprint TLS do peer — observação sem autenticação (anti-TOFU).

CML, FortiOS e RouterOS HTTPS compartilham a mesma medição SHA-256 do
certificado apresentado no handshake. A confirmação explícita fica na
aplicação (`device.host_identity.confirm`); este módulo só observa.
"""

from __future__ import annotations

import hashlib
import socket
import ssl


def fingerprint_tls(host: str, port: int, timeout_s: float = 5.0) -> str | None:
    """SHA-256 hex do certificado DER do peer, ou None se inalcançável."""
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((host, port), timeout=timeout_s) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as tls:
                der = tls.getpeercert(binary_form=True)
                if der:
                    return hashlib.sha256(der).hexdigest()
    except Exception:  # noqa: BLE001 — falha de observação → None (fail-closed no caller)
        return None
    return None
