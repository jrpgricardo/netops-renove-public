"""Simulador SSH Juniper Junos — Fase B (T447)."""

from __future__ import annotations

import socket
import threading
import time
from dataclasses import dataclass

import paramiko

SENHA_VALIDA = "segredo-valido"  # noqa: S105 — simulado de teste

SHOW_VERSION = """\
Hostname: sim-junos
Model: vMX
JUNOS Base OS boot [23.4R1.9]
Serial number: JN1234567890
"""


@dataclass(frozen=True)
class ModoJunos:
    nome: str
    porta: int
    auth_ok: bool = True
    resposta_vazia: bool = False
    atraso_s: float = 0.0


class _InterfaceJunos(paramiko.ServerInterface):
    def __init__(self, modo: ModoJunos) -> None:
        self._modo = modo
        self.comando = ""
        self.exec_event = threading.Event()

    def check_auth_password(self, username: str, password: str) -> int:
        if self._modo.atraso_s > 0:
            time.sleep(self._modo.atraso_s)
        if not self._modo.auth_ok:
            return paramiko.AUTH_FAILED
        if password == SENHA_VALIDA:
            return paramiko.AUTH_SUCCESSFUL
        return paramiko.AUTH_FAILED

    def check_auth_publickey(self, username: str, key: paramiko.PKey) -> int:
        return paramiko.AUTH_FAILED

    def get_allowed_auths(self, username: str) -> str:
        return "password"

    def check_channel_request(self, kind: str, chanid: int) -> int:
        if kind == "session":
            return paramiko.OPEN_SUCCEEDED
        return paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_exec_request(self, channel: paramiko.Channel, command: bytes | str) -> bool:
        self.comando = command.decode() if isinstance(command, bytes) else command
        self.exec_event.set()
        return True


def _atender(client: socket.socket, modo: ModoJunos, host_key: paramiko.RSAKey) -> None:
    transport: paramiko.Transport | None = None
    try:
        transport = paramiko.Transport(client)
        transport.add_server_key(host_key)
        server = _InterfaceJunos(modo)
        transport.start_server(server=server)
        channel = transport.accept(20)
        if channel is None:
            return
        if not server.exec_event.wait(15):
            return
        cmd = server.comando or ""
        if "show version" not in cmd.lower():
            channel.send_exit_status(0)
            return
        if modo.resposta_vazia:
            channel.send_exit_status(0)
            return
        channel.sendall(SHOW_VERSION.encode())
        channel.send_exit_status(0)
    except Exception:  # noqa: S110
        pass
    finally:
        try:
            if transport is not None:
                transport.close()
        except Exception:  # noqa: BLE001,S110
            pass
        try:
            client.close()
        except OSError:
            pass


def iniciar(modo: ModoJunos, host_key: paramiko.RSAKey) -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("0.0.0.0", modo.porta))  # noqa: S104
    sock.listen(64)
    print(f"junos-{modo.nome} :{modo.porta}", flush=True)
    while True:
        cli, _ = sock.accept()
        threading.Thread(target=_atender, args=(cli, modo, host_key), daemon=True).start()
