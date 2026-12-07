"""Simulador MikroTik RouterOS — SSH + REST read-only (T448)."""

from __future__ import annotations

import base64
import binascii
import http.server
import json
import socket
import ssl
import sys
import threading
from dataclasses import dataclass

import paramiko

SENHA_VALIDA = "segredo-valido"  # noqa: S105 — simulado de teste
SENHA_REST = "token-routeros-teste"  # noqa: S105 — valor sintético do Compose (Basic Auth)

RESOURCE_PRINT = """\
platform: MikroTik
board-name: RB4011
version: 7.12.1
serial-number: HFF09ABCD123
uptime: 86400
"""

RESOURCE_JSON = {
    "platform": "MikroTik",
    "board-name": "RB4011",
    "version": "7.12.1",
    "serial-number": "HFF09ABCD123",
    "uptime": "86400",
}


def _auth_rest_aceita(authorization: str) -> bool:
    """HTTP Basic (`https_basic` / B-034) — nunca registra credenciais; sem Bearer."""
    auth = authorization.strip()
    prefix = "Basic "
    if not auth.lower().startswith(prefix.lower()):
        return False
    try:
        decodificado = base64.b64decode(auth[len(prefix) :].strip(), validate=True)
        credenciais = decodificado.decode("utf-8")
    except (binascii.Error, UnicodeDecodeError, ValueError):
        return False
    usuario, separador, senha = credenciais.partition(":")
    if not separador or not usuario:
        return False
    return senha in (SENHA_REST, SENHA_VALIDA)


@dataclass(frozen=True)
class ModoRouterosSSH:
    nome: str
    porta: int
    auth_ok: bool = True
    resposta_vazia: bool = False


@dataclass(frozen=True)
class ModoRouterosAPI:
    nome: str
    porta: int
    status: int = 200
    exige_auth: bool = True
    cert: tuple[str, str] | None = None


class _InterfaceRouteros(paramiko.ServerInterface):
    def __init__(self, modo: ModoRouterosSSH) -> None:
        self._modo = modo
        self.comando = ""
        self.exec_event = threading.Event()

    def check_auth_password(self, username: str, password: str) -> int:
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


def _atender_ssh(client: socket.socket, modo: ModoRouterosSSH, host_key: paramiko.RSAKey) -> None:
    transport: paramiko.Transport | None = None
    try:
        transport = paramiko.Transport(client)
        transport.add_server_key(host_key)
        server = _InterfaceRouteros(modo)
        transport.start_server(server=server)
        channel = transport.accept(20)
        if channel is None:
            return
        if not server.exec_event.wait(15):
            return
        if modo.resposta_vazia:
            channel.send_exit_status(0)
            return
        if "resource print" in (server.comando or "").lower():
            channel.sendall(RESOURCE_PRINT.encode())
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


def iniciar_ssh(modo: ModoRouterosSSH, host_key: paramiko.RSAKey) -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("0.0.0.0", modo.porta))  # noqa: S104
    sock.listen(64)
    print(f"routeros-ssh-{modo.nome} :{modo.porta}", flush=True)
    while True:
        cli, _ = sock.accept()
        threading.Thread(target=_atender_ssh, args=(cli, modo, host_key), daemon=True).start()


class _HandlerAPI(http.server.BaseHTTPRequestHandler):
    modo: ModoRouterosAPI

    def log_message(self, *_args: object) -> None:
        return

    def _responder(self, status: int, corpo: dict[str, object]) -> None:
        dados = json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_GET(self) -> None:  # noqa: N802
        if not self.path.startswith("/rest/system/resource"):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        auth = self.headers.get("authorization", "")
        if self.modo.status == 401:
            self._responder(401, {"detail": "credencial inválida"})
            return
        if self.modo.status == 403:
            self._responder(403, {"detail": "sem permissão de leitura"})
            return
        if self.modo.exige_auth and not _auth_rest_aceita(auth):
            self._responder(401, {"detail": "credencial inválida"})
            return
        self._responder(200, RESOURCE_JSON)


def iniciar_api(modo: ModoRouterosAPI) -> None:
    handler = type("H", (_HandlerAPI,), {"modo": modo})
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", modo.porta), handler)  # noqa: S104
    if modo.cert:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=modo.cert[0], keyfile=modo.cert[1])
        servidor.socket = ctx.wrap_socket(servidor.socket, server_side=True)
    print(f"routeros-api-{modo.nome} :{modo.porta}", flush=True)
    servidor.serve_forever()


def main() -> int:
    _ = sys.argv
    return 0


if __name__ == "__main__":
    sys.exit(main())
