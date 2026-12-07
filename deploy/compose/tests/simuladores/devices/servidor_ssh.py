"""Simulador SSH — um comportamento por porta (T433, SC-005/006).

Cada listener produz um estado distinto pelo COMPORTAMENTO do serviço, não por
injeção de erro no worker. Senha válida: `segredo-valido` (somente teste).
"""

from __future__ import annotations

import socket
import threading
import time
from dataclasses import dataclass

import paramiko

SENHA_VALIDA = "segredo-valido"  # noqa: S105 — valor esperado pelo simulado de teste

SHOW_VERSION = """\
Cisco IOS XE Software, Version 17.9.1
hostname sim-iosxe
processor board id FGL12345678
"""


@dataclass(frozen=True)
class ModoSSH:
    nome: str
    porta: int
    auth_ok: bool = True
    permite_exec: bool = True
    atraso_s: float = 0.0
    resposta: str = SHOW_VERSION


class _InterfaceSSH(paramiko.ServerInterface):
    def __init__(self, modo: ModoSSH) -> None:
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


def _atender(client: socket.socket, modo: ModoSSH, host_key: paramiko.RSAKey) -> None:
    transport: paramiko.Transport | None = None
    try:
        transport = paramiko.Transport(client)
        transport.add_server_key(host_key)
        server = _InterfaceSSH(modo)
        transport.start_server(server=server)
        channel = transport.accept(20)
        if channel is None:
            return
        # Sem exec (só handshake de fingerprint): encerra limpo.
        if not server.exec_event.wait(15):
            return
        if not modo.permite_exec:
            if channel.recv_ready():
                channel.recv(4096)
            channel.send_stderr(b"Permission denied\r\n")
            channel.send_exit_status(1)
            return
        cmd = server.comando or ""
        corpo = modo.resposta if ("show version" in cmd or not cmd.strip()) else ""
        if corpo:
            channel.sendall(corpo.encode())
        channel.send_exit_status(0)
    except Exception:  # noqa: S110 — simulado de teste; sessão abortada pelo cliente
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


def iniciar(modo: ModoSSH, host_key: paramiko.RSAKey) -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("0.0.0.0", modo.porta))  # noqa: S104 — contêiner de teste
    sock.listen(64)
    print(f"ssh-{modo.nome} :{modo.porta}", flush=True)
    while True:
        cli, _ = sock.accept()
        threading.Thread(target=_atender, args=(cli, modo, host_key), daemon=True).start()


def gerar_chave(caminho: str) -> paramiko.RSAKey:
    chave = paramiko.RSAKey.generate(2048)
    chave.write_private_key_file(caminho)
    return chave


def carregar_chave(caminho: str) -> paramiko.RSAKey:
    return paramiko.RSAKey(filename=caminho)
