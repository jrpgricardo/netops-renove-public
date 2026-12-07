"""Simulador de inventário Nautobot — GET paginado em /api/dcim/devices/ (Inc 3A).

Responde no formato da API Nautobot com paginação offset/limit, para testes de
sincronização na VM Linux sem instância real do Nautobot.

Uso:
  python nautobot_inventory_sim.py [porta] [--tls cert.pem chave.pem]
"""

from __future__ import annotations

import http.server
import json
import ssl
import sys
import urllib.parse

TOKEN_ESPERADO = "token-do-simulado"  # noqa: S105
CONTADOR_GET = 0
CONTADOR_ESCRITA = 0

DISPOSITIVOS = [
    {
        "id": "11111111-2222-3333-4444-555555555555",
        "name": "sw-core-01",
        "serial": "ABC123",
        "primary_ip": {"display": "10.99.0.11/24", "address": "10.99.0.11/24"},
        "site": {"name": "DC-SP"},
        "device_type": {"manufacturer": {"name": "Cisco"}, "model": "C9300"},
        "status": {"value": "active", "label": "Active"},
    },
    {
        "id": "22222222-3333-4444-5555-666666666666",
        "name": "sw-borda-02",
        "serial": "DEF456",
        "primary_ip": {"display": "10.99.0.12/24", "address": "10.99.0.12/24"},
        "site": {"name": "DC-SP"},
        "device_type": {"manufacturer": {"name": "Cisco"}, "model": "C9300"},
        "status": {"value": "active", "label": "Active"},
    },
    {
        "id": "33333333-4444-5555-6666-777777777777",
        "name": "fw-perimetro",
        "serial": "GHI789",
        "primary_ip": {"display": "10.99.0.13/24", "address": "10.99.0.13/24"},
        "site": {"name": "DC-RJ"},
        "device_type": {"manufacturer": {"name": "Fortinet"}, "model": "FG-100F"},
        "status": {"value": "active", "label": "Active"},
    },
]


class InventarioNautobot(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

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
        global CONTADOR_GET  # noqa: PLW0603
        caminho = self.path.split("?")[0]
        if caminho == "/__stats":
            self._responder(
                200,
                {"get": CONTADOR_GET, "writes": CONTADOR_ESCRITA},
            )
            return
        if caminho != "/api/dcim/devices/":
            self._responder(404, {"detail": "caminho desconhecido"})
            return

        CONTADOR_GET += 1

        if self.headers.get("authorization") != f"Token {TOKEN_ESPERADO}":
            self._responder(401, {"detail": "credencial inválida"})
            return

        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        offset = int(query.get("offset", ["0"])[0])
        limit = int(query.get("limit", ["50"])[0])
        total = len(DISPOSITIVOS)
        fatia = DISPOSITIVOS[offset : offset + limit]

        self._responder(200, {"count": total, "results": fatia})

    def do_POST(self) -> None:  # noqa: N802
        global CONTADOR_ESCRITA  # noqa: PLW0603
        CONTADOR_ESCRITA += 1
        self._responder(405, {"detail": "somente leitura"})

    def do_PUT(self) -> None:  # noqa: N802
        global CONTADOR_ESCRITA  # noqa: PLW0603
        CONTADOR_ESCRITA += 1
        self._responder(405, {"detail": "somente leitura"})

    def do_PATCH(self) -> None:  # noqa: N802
        global CONTADOR_ESCRITA  # noqa: PLW0603
        CONTADOR_ESCRITA += 1
        self._responder(405, {"detail": "somente leitura"})

    def do_DELETE(self) -> None:  # noqa: N802
        global CONTADOR_ESCRITA  # noqa: PLW0603
        CONTADOR_ESCRITA += 1
        self._responder(405, {"detail": "somente leitura"})


def main() -> int:
    porta = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8444
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", porta), InventarioNautobot)  # noqa: S104

    if "--tls" in sys.argv:
        i = sys.argv.index("--tls")
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=sys.argv[i + 1], keyfile=sys.argv[i + 2])
        servidor.socket = ctx.wrap_socket(servidor.socket, server_side=True)

    print(f"inventário Nautobot simulado em {porta}", flush=True)
    servidor.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
