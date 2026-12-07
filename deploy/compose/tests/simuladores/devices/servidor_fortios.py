"""Simulador HTTPS FortiOS — estados de API por porta (T433, F1 SC-FTG-R)."""

from __future__ import annotations

import http.server
import json
import ssl
import sys
import time
from dataclasses import dataclass

TOKEN_ESPERADO = "token-fortios-teste"  # noqa: S105 — simulado de teste
DEMORA_S = 8.0


@dataclass(frozen=True)
class ModoFortios:
    nome: str
    porta: int
    status: int = 200
    exige_token: bool = True
    lento: bool = False
    incluir_vdom: bool = True
    parcial: bool = False
    # Corpo JSON atípico (lista, chaves compostas, etc.) — parser não inventa.
    corpo_inesperado: object | None = None
    # Texto bruto não-JSON (endpoint incompatível / proxy quebrado).
    texto_bruto: str | None = None
    cert: tuple[str, str] | None = None


class _Handler(http.server.BaseHTTPRequestHandler):
    modo: ModoFortios

    def log_message(self, *_args: object) -> None:
        return

    def _responder_bytes(self, status: int, dados: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _responder(self, status: int, corpo: object) -> None:
        dados = json.dumps(corpo).encode()
        self._responder_bytes(status, dados, "application/json")

    def do_GET(self) -> None:  # noqa: N802
        if self.modo.lento:
            time.sleep(DEMORA_S)
        # Somente monitor/status — qualquer outra rota = endpoint incompatível (404).
        if not self.path.startswith("/api/v2/monitor/system/status"):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        if self.modo.status == 404:
            self._responder(404, {"detail": "monitor/status indisponível"})
            return
        if self.modo.status in (500, 502, 503):
            self._responder(self.modo.status, {"detail": "indisponivel"})
            return
        auth = self.headers.get("authorization", "")
        if self.modo.status == 401:
            # Nunca ecoar Authorization / token no corpo (sanitização F1).
            self._responder(401, {"detail": "token inválido"})
            return
        if self.modo.status == 403:
            self._responder(403, {"detail": "sem permissão de leitura"})
            return
        if self.modo.exige_token and auth != f"Bearer {TOKEN_ESPERADO}":
            self._responder(401, {"detail": "token inválido"})
            return
        if self.modo.texto_bruto is not None:
            self._responder_bytes(200, self.modo.texto_bruto.encode(), "text/plain")
            return
        if self.modo.corpo_inesperado is not None:
            self._responder(200, self.modo.corpo_inesperado)
            return
        if self.modo.parcial:
            results: dict[str, object] = {"hostname": "fw-lab-parcial"}
            if self.modo.incluir_vdom:
                results["vdom"] = "root"
            self._responder(200, {"results": results})
            return
        results_ok: dict[str, object] = {
            "hostname": "fw-lab",
            "model": "FG-100F",
            "version": "v7.4.1",
            "serial": "FG100FTK12345678",
            "uptime": 86400,
        }
        if self.modo.incluir_vdom:
            results_ok["vdom"] = "root"
        self._responder(200, {"results": results_ok})

    def do_POST(self) -> None:  # noqa: N802
        # F1 RO: escrita recusada no simulador de leitura.
        self._responder(405, {"detail": "metodo_nao_permitido_f1_ro"})

    def do_PUT(self) -> None:  # noqa: N802
        self._responder(405, {"detail": "metodo_nao_permitido_f1_ro"})

    def do_DELETE(self) -> None:  # noqa: N802
        self._responder(405, {"detail": "metodo_nao_permitido_f1_ro"})


def iniciar(modo: ModoFortios) -> None:
    handler = type("H", (_Handler,), {"modo": modo})
    # Rede de teste isolada — escuta em todas as interfaces do contêiner.
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", modo.porta), handler)  # noqa: S104
    if modo.cert:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=modo.cert[0], keyfile=modo.cert[1])
        servidor.socket = ctx.wrap_socket(servidor.socket, server_side=True)
    print(f"fortios-{modo.nome} :{modo.porta}", flush=True)
    servidor.serve_forever()


def main() -> int:
    modo_nome = sys.argv[1] if len(sys.argv) > 1 else "ok"
    porta = int(sys.argv[2]) if len(sys.argv) > 2 else 8450
    modos = {
        "ok": ModoFortios("ok", porta),
        "ok-sem-vdom": ModoFortios("ok-sem-vdom", porta, incluir_vdom=False),
        "parcial": ModoFortios("parcial", porta, parcial=True),
        "parcial-sem-vdom": ModoFortios(
            "parcial-sem-vdom", porta, parcial=True, incluir_vdom=False,
        ),
        "401": ModoFortios("401", porta, status=401, exige_token=False),
        "403": ModoFortios("403", porta, status=403, exige_token=False),
        "404": ModoFortios("404", porta, status=404, exige_token=False),
        "500": ModoFortios("500", porta, status=500, exige_token=False),
        "lento": ModoFortios("lento", porta, lento=True),
        "inesperado": ModoFortios(
            "inesperado",
            porta,
            corpo_inesperado={
                "results": {
                    "hostname": {"nested": True},
                    "model": ["FG"],
                    "version": True,
                    "serial": "",
                    "uptime": {"secs": 1},
                    "vdom": {"name": "root"},
                    "extra": "ignorado",
                },
            },
        ),
        "nao-json": ModoFortios(
            "nao-json",
            porta,
            texto_bruto="<html>not-json</html>",
        ),
    }
    modo = modos.get(modo_nome, modos["ok"])
    iniciar(modo)
    return 0


if __name__ == "__main__":
    sys.exit(main())
