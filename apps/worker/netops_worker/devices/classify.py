"""Classificação de vereditos de dispositivo (T431, ADR-0021)."""

from __future__ import annotations

import socket
import ssl
from typing import Literal

import httpx

Veredito = Literal[
    "success",
    "target_out_of_range",
    "unreachable",
    "protocol_unavailable",
    "tls_or_cert_error",
    "auth_failure",
    "insufficient_authorization",
    "method_incompatible",
    "credential_version_unavailable",
    "host_identity_untrusted",
    "host_identity_pending",
    "timeout",
]


def classificar_excecao(erro: BaseException) -> Veredito:
    if isinstance(erro, ssl.SSLError):
        return "tls_or_cert_error"
    texto = f"{type(erro).__name__} {erro}".lower()
    if any(m in texto for m in ("certificate", "ssl", "tls")):
        return "tls_or_cert_error"
    if isinstance(erro, httpx.TimeoutException):
        return "timeout"
    if isinstance(erro, (TimeoutError, socket.timeout)):
        return "timeout"
    if "timed out" in texto:
        return "timeout"
    if isinstance(erro, ConnectionRefusedError):
        return "protocol_unavailable"
    if isinstance(erro, httpx.ConnectError):
        if "refused" in texto:
            return "protocol_unavailable"
        return "unreachable"
    if isinstance(erro, OSError):
        return "unreachable"
    return "unreachable"
