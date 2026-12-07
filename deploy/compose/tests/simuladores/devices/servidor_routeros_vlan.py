"""Simulador RouterOS bridge-vlan — laboratório AWX (W2-RosVlan, ADR-0036/0037).

NÃO é RB5009 nem equipamento real. HTTP simples espelhando o contrato REST
`/rest/interface/bridge/vlan` (D-7-05 B): tagged/untagged + vlan_id ∈ 3000–3010.
Objetivo: exercitar playbook AWX → uri → pós-check → rollback sem hardware.

Contrato:
  GET  /health
  GET  /rest/system/resource  — precheck (board-name, version, uptime)
  GET  /rest/interface/bridge — precheck (ponte padrão `bridge`; estado inicial seedável)
  GET  /rest/interface/bridge/port — precheck (portas no bridge; seedável)
  GET  /rest/interface/bridge/vlan[?bridge=&vlan-ids=]
  PUT  /rest/interface/bridge/vlan  {bridge, vlan-ids, tagged, untagged?, comment?}
  DELETE /rest/interface/bridge/vlan/<id>

Modos CLI (posicional): ok | fail | partial — mesma semântica do simulador IOS-XE VLAN.
Auth: HTTP Basic (`https_basic` / B-034) — senha = `AWX_LAB_SIM_TOKEN` (Compose);
nunca credencial real; sem Bearer.
"""

from __future__ import annotations

import base64
import binascii
import http.server
import json
import os
import sys
import uuid
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlparse

SENHA_REST = os.environ.get(
    "AWX_LAB_SIM_TOKEN",
    "token-routeros-vlan-teste",  # noqa: S105 — simulado de teste
)

VLAN_MIN = 3000
VLAN_MAX = 3010

_RESOURCE_PRECHECK = {
    "board-name": "sim-routeros",
    "version": "7.x-sim",
    "uptime": "1h",
}


def _bridges_padrao() -> list[dict[str, object]]:
    return [{"name": "bridge", ".id": "*0", "disabled": "false"}]


def _ports_padrao() -> list[dict[str, object]]:
    return [
        {"interface": "ether2", "bridge": "bridge", ".id": "*1"},
        {"interface": "ether3", "bridge": "bridge", ".id": "*2"},
    ]


def _auth_rest_aceita(authorization: str) -> bool:
    """HTTP Basic (`https_basic`) — nunca registra credenciais; sem Bearer."""
    auth = authorization.strip()
    prefix = "Basic "
    if not auth.lower().startswith(prefix.lower()):
        return False
    try:
        decodificado = base64.b64decode(auth[len(prefix) :].strip(), validate=True)
        credenciais = decodificado.decode("utf-8")
    except (binascii.Error, UnicodeDecodeError, ValueError):
        return False
    _usuario, separador, senha = credenciais.partition(":")
    if not separador:
        return False
    return senha == SENHA_REST


@dataclass(frozen=True)
class ModoRouterosVlan:
    nome: str
    porta: int
    exige_auth: bool = True


@dataclass
class _Estado:
    bridges: list[dict[str, object]] = field(default_factory=_bridges_padrao)
    ports: list[dict[str, object]] = field(default_factory=_ports_padrao)
    entradas: dict[str, dict[str, object]] = field(default_factory=dict)


def _vlan_int(raw: object) -> int | None:
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


class _Handler(http.server.BaseHTTPRequestHandler):
    modo: ModoRouterosVlan
    estado: _Estado

    def log_message(self, *_args: object) -> None:
        return

    def _responder(self, status: int, corpo: object) -> None:
        dados = json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(dados.__len__()))
        self.end_headers()
        self.wfile.write(dados)

    def _autenticado(self) -> bool:
        if not self.modo.exige_auth:
            return True
        auth = self.headers.get("authorization", "")
        return _auth_rest_aceita(auth)

    def _ler_json(self) -> dict[str, object]:
        tamanho = int(self.headers.get("content-length", "0") or "0")
        bruto = self.rfile.read(tamanho) if tamanho else b"{}"
        try:
            parsed = json.loads(bruto.decode() or "{}")
        except json.JSONDecodeError:
            return {}
        return parsed if isinstance(parsed, dict) else {}

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._responder(200, {"status": "ok"})
            return
        if not self._autenticado():
            self._responder(401, {"detail": "credencial inválida"})
            return
        path = parsed.path
        if path == "/rest/system/resource":
            self._responder(200, _RESOURCE_PRECHECK)
            return
        if path == "/rest/interface/bridge":
            self._responder(200, list(self.estado.bridges))
            return
        if path == "/rest/interface/bridge/port":
            self._responder(200, list(self.estado.ports))
            return
        if path == "/rest/interface/bridge/vlan":
            qs = parse_qs(parsed.query)
            bridge = (qs.get("bridge") or [None])[0]
            vlan_ids = (qs.get("vlan-ids") or qs.get("vlan_ids") or [None])[0]
            itens = list(self.estado.entradas.values())
            if bridge is not None:
                itens = [e for e in itens if e.get("bridge") == bridge]
            if vlan_ids is not None:
                itens = [e for e in itens if str(e.get("vlan-ids")) == str(vlan_ids)]
            self._responder(200, itens)
            return
        self._responder(404, {"detail": "rota desconhecida"})

    def do_PUT(self) -> None:  # noqa: N802
        if not self._autenticado():
            self._responder(401, {"detail": "credencial inválida"})
            return
        if urlparse(self.path).path != "/rest/interface/bridge/vlan":
            self._responder(404, {"detail": "rota desconhecida"})
            return
        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_injetada"})
            return
        body = self._ler_json()
        bridge = str(body.get("bridge") or "").strip()
        vlan_raw = body.get("vlan-ids") if "vlan-ids" in body else body.get("vlan_id")
        vlan = _vlan_int(vlan_raw)
        tagged = body.get("tagged")
        if not bridge or vlan is None:
            self._responder(422, {"detail": "parametro_invalido_lab_routeros_vlan"})
            return
        if vlan < VLAN_MIN or vlan > VLAN_MAX:
            self._responder(422, {"detail": "routeros_vlan_id_invalido"})
            return
        if not isinstance(tagged, list) or len(tagged) < 1:
            self._responder(422, {"detail": "parametro_invalido_lab_routeros_vlan"})
            return
        untagged = body.get("untagged") if isinstance(body.get("untagged"), list) else []
        comment = str(body.get("comment") or body.get("name") or "")
        existente_id = next(
            (
                eid
                for eid, e in self.estado.entradas.items()
                if e.get("bridge") == bridge and str(e.get("vlan-ids")) == str(vlan)
            ),
            None,
        )
        if self.modo.nome == "partial":
            # 200 sem persistir — drift para o pós-check.
            self._responder(
                200,
                {
                    ".id": existente_id or str(uuid.uuid4()),
                    "bridge": bridge,
                    "vlan-ids": str(vlan),
                    "tagged": tagged,
                    "untagged": untagged,
                    "comment": comment,
                },
            )
            return
        eid = existente_id or str(uuid.uuid4())
        registro = {
            ".id": eid,
            "bridge": bridge,
            "vlan-ids": str(vlan),
            "tagged": tagged,
            "untagged": untagged,
            "comment": comment,
        }
        self.estado.entradas[eid] = registro
        self._responder(200, registro)

    def do_DELETE(self) -> None:  # noqa: N802
        if not self._autenticado():
            self._responder(401, {"detail": "credencial inválida"})
            return
        parsed = urlparse(self.path)
        prefix = "/rest/interface/bridge/vlan/"
        if not parsed.path.startswith(prefix):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_injetada"})
            return
        eid = parsed.path[len(prefix) :]
        if eid not in self.estado.entradas:
            self._responder(404, {"detail": "nao_encontrado"})
            return
        if self.modo.nome != "partial":
            del self.estado.entradas[eid]
        self._responder(200, {"detail": "removido", ".id": eid})


def main(argv: list[str]) -> int:
    nome = argv[1] if len(argv) > 1 else "ok"
    porta = int(argv[2]) if len(argv) > 2 else 8490
    if nome not in {"ok", "fail", "partial"}:
        print(f"modo inválido: {nome}", file=sys.stderr)
        return 2
    modo = ModoRouterosVlan(nome=nome, porta=porta)
    estado = _Estado()

    class H(_Handler):
        pass

    H.modo = modo
    H.estado = estado
    with http.server.ThreadingHTTPServer(("0.0.0.0", porta), H) as httpd:
        print(f"servidor_routeros_vlan modo={nome} porta={porta}", flush=True)
        httpd.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
