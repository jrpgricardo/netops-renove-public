"""Smoke tests — GETs de precheck do simulador RouterOS VLAN (sem Docker)."""

from __future__ import annotations

import base64
import json
import sys
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

_DEVICES = Path(__file__).resolve().parent
if str(_DEVICES) not in sys.path:
    sys.path.insert(0, str(_DEVICES))

import servidor_routeros_vlan as sim  # noqa: E402


def _basic_auth_header(senha: str) -> str:
    token = base64.b64encode(f"awx:{senha}".encode()).decode()
    return f"Basic {token}"


def _get_json(url: str, auth_header: str) -> tuple[int, object]:
    req = urllib.request.Request(url, headers={"Authorization": auth_header})
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        body = exc.read().decode()
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = body
        return exc.code, parsed


def test_get_precheck_routes_ephemeral_server() -> None:
    modo = sim.ModoRouterosVlan(nome="ok", porta=0)
    estado = sim._Estado()

    class H(sim._Handler):
        pass

    H.modo = modo
    H.estado = estado

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
    porta = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        auth = _basic_auth_header(sim.SENHA_REST)
        base = f"http://127.0.0.1:{porta}"

        status, resource = _get_json(f"{base}/rest/system/resource", auth)
        assert status == 200
        assert resource == {
            "board-name": "sim-routeros",
            "version": "7.x-sim",
            "uptime": "1h",
        }

        status, bridges = _get_json(f"{base}/rest/interface/bridge", auth)
        assert status == 200
        assert isinstance(bridges, list)
        assert bridges == [
            {"name": "bridge", ".id": "*0", "disabled": "false"},
        ]

        status, ports = _get_json(f"{base}/rest/interface/bridge/port", auth)
        assert status == 200
        assert isinstance(ports, list)
        assert {p["interface"] for p in ports} == {"ether2", "ether3"}
        for p in ports:
            assert p["bridge"] == "bridge"
            assert ".id" in p

        status, vlans = _get_json(f"{base}/rest/interface/bridge/vlan", auth)
        assert status == 200
        assert vlans == []

        status, health = _get_json(f"{base}/health", "")
        assert status == 200
        assert health == {"status": "ok"}
    finally:
        httpd.shutdown()
        thread.join(timeout=5)
