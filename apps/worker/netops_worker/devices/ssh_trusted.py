"""Conexão SSH com chave de host explícita — sem AutoAddPolicy/TOFU."""

from __future__ import annotations

import hashlib
import io
import socket
from typing import Literal

import paramiko

VereditoConexao = Literal[
    "host_identity_untrusted",
    "auth_failure",
    "timeout",
    "unreachable",
    "protocol_unavailable",
]


def _rotulo_host(host: str, port: int) -> str:
    """Paramiko indexa host keys como `[ip]:porta` quando a porta ≠ 22."""
    return host if port == 22 else f"[{host}]:{port}"


def fingerprint_ssh(host: str, port: int, timeout_s: float = 5.0) -> str | None:
    chave = obter_chave_remota(host, port, timeout_s)
    if chave is None:
        return None
    return chave[1]


def obter_chave_remota(
    host: str,
    port: int,
    timeout_s: float,
) -> tuple[paramiko.PKey, str] | None:
    try:
        sock = socket.create_connection((host, port), timeout=timeout_s)
    except OSError:
        return None
    try:
        transport = paramiko.Transport(sock)
        transport.start_client(timeout=timeout_s)
        key = transport.get_remote_server_key()
        material = key.asbytes()
        fp = hashlib.sha256(material).hexdigest()
        transport.close()
        return key, fp
    except Exception:  # noqa: BLE001
        return None


def conectar_ssh(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_s: float,
) -> tuple[paramiko.SSHClient | None, str | None, VereditoConexao | None]:
    """Abre sessão SSH pinando a chave observada no handshake."""
    from netops_worker.devices.classify import classificar_excecao

    remoto = obter_chave_remota(host, port, timeout_s)
    if remoto is None:
        return None, None, "unreachable"
    chave, fp = remoto
    if fp and known_fingerprint and fp != known_fingerprint:
        return None, fp, "host_identity_untrusted"

    cliente = paramiko.SSHClient()
    cliente.set_missing_host_key_policy(paramiko.RejectPolicy())
    cliente.get_host_keys().add(_rotulo_host(host, port), chave.get_name(), chave)
    try:
        if auth_method == "ssh_key":
            pkey = paramiko.RSAKey.from_private_key(
                io.StringIO(secret.get("private_key", "")),
            )
            cliente.connect(
                host,
                port=port,
                pkey=pkey,
                look_for_keys=False,
                allow_agent=False,
                timeout=timeout_s,
                banner_timeout=timeout_s,
                auth_timeout=timeout_s,
            )
        else:
            cliente.connect(
                host,
                port=port,
                username=secret.get("username", "admin"),
                password=secret.get("password", ""),
                look_for_keys=False,
                allow_agent=False,
                timeout=timeout_s,
                banner_timeout=timeout_s,
                auth_timeout=timeout_s,
            )
    except paramiko.AuthenticationException as e:
        texto = f"{e}".lower()
        if "timeout" in texto or "timed out" in texto:
            return None, fp, "timeout"
        return None, fp, "auth_failure"
    except Exception as e:  # noqa: BLE001
        veredito = classificar_excecao(e)
        if veredito == "unreachable":
            return None, fp, "unreachable"
        if veredito == "timeout":
            return None, fp, "timeout"
        if veredito == "protocol_unavailable":
            return None, fp, "protocol_unavailable"
        return None, fp, "unreachable"
    return cliente, fp, None
