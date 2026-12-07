"""Simulador Cisco IOS-XE VLAN — laboratório AWX Real (T1042, ADR-0036).

NÃO é equipamento real. HTTP simples (não NETCONF/SSH real): a fidelidade do
protocolo IOS-XE não é o objetivo deste incremento — o objetivo é exercitar o
pipeline AWX → playbook → alvo → pós-check → rollback contra um alvo
determinístico e sem risco (D-6-01 A).

Contrato:
  GET  /health                    → {"status": "ok"}
  GET  /vlans/<id>                 → estado atual (id, name, state)
  PUT  /vlans/<id>  {name, state}  → cria/atualiza (state=present) ou remove
                                      (state=absent)

Modos de simulação (posicional na CLI, como os demais simuladores deste
diretório):
  ok       — aplica exatamente o que foi pedido
  fail     — todo PUT devolve 500 sem alterar estado
  partial  — PUT devolve 200 mas NÃO aplica a mudança (drift para o pós-check
             detectar) — mesmo padrão de `sucesso_parcial` do Corte B

Token efêmero de teste — nunca é credencial real (mesmo padrão de
`servidor_fortios.py`).
"""

from __future__ import annotations

import http.server
import json
import os
import sys
from dataclasses import dataclass, field

# Preferir token efêmero do Compose (AWX_LAB_SIM_TOKEN); fallback só para
# execução local de smoke fora do Compose. Nunca é credencial real.
TOKEN_ESPERADO = os.environ.get(
    "AWX_LAB_SIM_TOKEN",
    "token-iosxe-vlan-teste",  # noqa: S105 — simulado de teste
)


@dataclass(frozen=True)
class ModoIosxeVlan:
    nome: str
    porta: int
    exige_token: bool = True


@dataclass
class _EstadoVlans:
    # id -> {"name": str, "state": "present"|"absent"}
    vlans: dict[str, dict[str, str]] = field(default_factory=dict)


class _Handler(http.server.BaseHTTPRequestHandler):
    modo: ModoIosxeVlan
    estado: _EstadoVlans

    def log_message(self, *_args: object) -> None:
        return

    def _responder(self, status: int, corpo: dict[str, object]) -> None:
        dados = json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _autenticado(self) -> bool:
        if not self.modo.exige_token:
            return True
        auth = self.headers.get("authorization", "")
        return auth == f"Bearer {TOKEN_ESPERADO}"

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._responder(200, {"status": "ok"})
            return
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        if self.path.startswith("/vlans/"):
            vlan_id = self.path.rsplit("/", 1)[-1]
            atual = self.estado.vlans.get(vlan_id)
            if not atual:
                self._responder(404, {"detail": "vlan_nao_encontrada", "vlan_id": vlan_id})
                return
            self._responder(200, {"vlan_id": vlan_id, **atual})
            return
        self._responder(404, {"detail": "rota desconhecida"})

    def do_PUT(self) -> None:  # noqa: N802
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        if not self.path.startswith("/vlans/"):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        vlan_id = self.path.rsplit("/", 1)[-1]
        tamanho = int(self.headers.get("content-length", "0") or "0")
        bruto = self.rfile.read(tamanho) if tamanho else b"{}"
        try:
            pedido = json.loads(bruto or b"{}")
        except json.JSONDecodeError:
            self._responder(400, {"detail": "corpo_invalido"})
            return

        estado_pedido = pedido.get("state", "present")
        nome_pedido = pedido.get("name", "")

        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_simulada_iosxe"})
            return

        if self.modo.nome == "partial":
            # Devolve sucesso mas NÃO aplica — drift para o pós-check achar.
            self._responder(200, {
                "vlan_id": vlan_id,
                "name": nome_pedido,
                "state": estado_pedido,
                "applied": False,
            })
            return

        if estado_pedido == "absent":
            self.estado.vlans.pop(vlan_id, None)
            self._responder(200, {"vlan_id": vlan_id, "state": "absent", "applied": True})
            return

        self.estado.vlans[vlan_id] = {"name": nome_pedido, "state": "present"}
        self._responder(200, {
            "vlan_id": vlan_id,
            "name": nome_pedido,
            "state": "present",
            "applied": True,
        })


def iniciar(modo: ModoIosxeVlan) -> None:
    estado = _EstadoVlans()
    handler = type("H", (_Handler,), {"modo": modo, "estado": estado})
    # Rede de teste isolada — escuta em todas as interfaces do contêiner.
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", modo.porta), handler)  # noqa: S104
    print(f"iosxe-vlan-{modo.nome} :{modo.porta}", flush=True)
    servidor.serve_forever()


def main() -> int:
    modo_nome = sys.argv[1] if len(sys.argv) > 1 else "ok"
    porta = int(sys.argv[2]) if len(sys.argv) > 2 else 8470
    modos = {
        "ok": ModoIosxeVlan("ok", porta),
        "fail": ModoIosxeVlan("fail", porta),
        "partial": ModoIosxeVlan("partial", porta),
    }
    modo = modos.get(modo_nome, modos["ok"])
    iniciar(modo)
    return 0


if __name__ == "__main__":
    sys.exit(main())
