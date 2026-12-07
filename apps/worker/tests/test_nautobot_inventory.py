"""Inventário Nautobot paginado — testes unitários com HTTP simulado."""

from __future__ import annotations

from typing import Any

import pytest

from netops_worker.connectors.nautobot_inventory import (
    CAMINHO_INVENTARIO,
    CAMINHOS,
    DispositivoSanitizado,
    InterfaceSanitizada,
    IpSanitizado,
    PlatformSanitizada,
    RackSanitizado,
    buscar_pagina,
    sanitizar_dispositivo,
    sanitizar_interface,
    sanitizar_ip,
    sanitizar_platform,
    sanitizar_rack,
)

SEGREDO = "token-efemero-teste"
BASE = "https://nautobot.lab"


class RespostaFake:
    def __init__(self, status_code: int, payload: Any | None = None) -> None:
        self.status_code = status_code
        self._payload = payload
        self.text = ""

    def json(self) -> Any:
        if self._payload is None:
            raise ValueError("sem json")
        return self._payload


class ClienteFake:
    def __init__(self, resposta: RespostaFake) -> None:
        self.resposta = resposta
        self.chamadas: list[tuple[str, str, dict[str, str] | None, dict[str, int] | None]] = []

    def __enter__(self) -> ClienteFake:
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def get(
        self,
        url: str,
        headers: dict[str, str] | None = None,
        params: dict[str, int] | None = None,
    ) -> RespostaFake:
        self.chamadas.append(("GET", url, headers, params))
        return self.resposta

    def post(self, *_args: Any, **_kwargs: Any) -> RespostaFake:
        raise AssertionError("POST não permitido no inventário Nautobot")

    def put(self, *_args: Any, **_kwargs: Any) -> RespostaFake:
        raise AssertionError("PUT não permitido no inventário Nautobot")

    def patch(self, *_args: Any, **_kwargs: Any) -> RespostaFake:
        raise AssertionError("PATCH não permitido no inventário Nautobot")

    def delete(self, *_args: Any, **_kwargs: Any) -> RespostaFake:
        raise AssertionError("DELETE não permitido no inventário Nautobot")


def _cliente_com(payload: dict[str, Any]) -> type[ClienteFake]:
    resposta = RespostaFake(200, payload)

    def fabrica(**_kwargs: object) -> ClienteFake:
        return ClienteFake(resposta)

    return fabrica  # type: ignore[return-value]


DISPOSITIVO_BRUTO = {
    "id": "11111111-2222-3333-4444-555555555555",
    "name": "sw-core-01",
    "serial": "ABC123",
    "primary_ip": {"display": "10.0.0.1/24", "address": "10.0.0.1/24"},
    "site": {"name": "DC-SP"},
    "device_type": {"manufacturer": {"name": "Cisco"}, "model": "C9300"},
    "status": {"value": "active", "label": "Active"},
    "url": "https://nautobot.lab/api/dcim/devices/111/",
    "config_context": {"senha": "nao-deve-vazar"},
}


def test_sanitizar_dispositivo_extrai_campos_permitidos() -> None:
    d = sanitizar_dispositivo(DISPOSITIVO_BRUTO)
    assert d == DispositivoSanitizado(
        id="11111111-2222-3333-4444-555555555555",
        name="sw-core-01",
        serial="ABC123",
        primary_ip="10.0.0.1",
        site="DC-SP",
        manufacturer="Cisco",
        model="C9300",
        status="Active",
    )
    assert "senha" not in str(d)
    assert "url" not in str(d)


def test_sanitizar_dispositivo_variantes_e_lixo() -> None:
    assert sanitizar_dispositivo("nao-dict") is None
    assert sanitizar_dispositivo({"id": 1, "name": "x"}) is None
    assert sanitizar_dispositivo({"id": "ok", "name": ""}) is None
    parcial = {
        "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        "name": "sw-edge",
        "primary_ip": {"address": "10.1.2.3/32"},
        "site": {"name": "LAB"},
        "device_type": {"manufacturer": "nao-dict", "model": 12},
        "status": "offline",
        "serial": 99,
        "tags": [
            "lab",
            {"name": "core"},
            {"slug": "edge"},
            12,
            "  ",
            *[{"name": f"t{i}"} for i in range(40)],
        ],
        "primary_ip_host": None,
    }
    d = sanitizar_dispositivo(parcial)
    assert d is not None
    assert d.primary_ip == "10.1.2.3"
    assert d.site == "LAB"
    assert d.status == "offline"
    assert d.manufacturer is None
    assert d.model is None
    assert d.serial is None
    assert "lab" in d.tags
    assert "core" in d.tags
    assert "edge" in d.tags
    assert len(d.tags) == 32
    # primary_ip não-dict / vazio
    assert sanitizar_dispositivo(
        {"id": "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", "name": "x", "primary_ip": "x"}
    ).primary_ip is None  # type: ignore[union-attr]
    assert sanitizar_dispositivo(
        {
            "id": "cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee",
            "name": "y",
            "primary_ip": {"host": "9.9.9.9"},
            "device_type": "nao-dict",
        }
    ).primary_ip == "9.9.9.9"  # type: ignore[union-attr]
    assert sanitizar_interface({"id": "z", "name": ""}) is None
    assert sanitizar_ip({"id": "z"}) is None
    assert sanitizar_rack({"id": "z", "name": ""}) is None
    assert sanitizar_platform({"id": "z", "name": ""}) is None
    assert sanitizar_interface(None) is None
    assert sanitizar_ip(None) is None
    assert sanitizar_rack(None) is None


def test_buscar_pagina_retorna_inventario_sanitizado() -> None:
    cliente = _cliente_com({"count": 3, "results": [DISPOSITIVO_BRUTO, DISPOSITIVO_BRUTO]})
    resultado = buscar_pagina(BASE, SEGREDO, offset=0, limit=2, cliente=cliente)  # type: ignore[arg-type]

    assert resultado.erro_sanitizado is None
    assert resultado.count == 3
    assert len(resultado.results) == 2
    assert resultado.next_offset == 2
    primeiro = resultado.results[0]
    assert isinstance(primeiro, DispositivoSanitizado)
    assert primeiro.name == "sw-core-01"


def test_buscar_pagina_usa_token_e_somente_get() -> None:
    cliente_inst: ClienteFake | None = None

    def fabrica(**_kwargs: object) -> ClienteFake:
        nonlocal cliente_inst
        cliente_inst = ClienteFake(RespostaFake(200, {"count": 0, "results": []}))
        return cliente_inst

    buscar_pagina(BASE, SEGREDO, cliente=fabrica)  # type: ignore[arg-type]

    assert cliente_inst is not None
    metodo, url, headers, params = cliente_inst.chamadas[0]
    assert metodo == "GET"
    assert url == f"{BASE}{CAMINHO_INVENTARIO}"
    assert headers is not None
    assert headers["authorization"] == f"Token {SEGREDO}"
    assert params == {"offset": 0, "limit": 50}
    assert SEGREDO not in url


def test_buscar_pagina_sem_proxima_pagina() -> None:
    cliente = _cliente_com({"count": 1, "results": [DISPOSITIVO_BRUTO]})
    resultado = buscar_pagina(BASE, SEGREDO, offset=0, limit=50, cliente=cliente)  # type: ignore[arg-type]
    assert resultado.next_offset is None


@pytest.mark.parametrize("status", [401, 403, 500])
def test_buscar_pagina_classifica_erros_http(status: int) -> None:
    def fabrica(**_kwargs: object) -> ClienteFake:
        return ClienteFake(RespostaFake(status, {}))

    resultado = buscar_pagina(BASE, SEGREDO, cliente=fabrica)  # type: ignore[arg-type]
    assert resultado.erro_sanitizado is not None
    assert SEGREDO not in resultado.erro_sanitizado


def test_o_segredo_nao_aparece_na_resposta() -> None:
    cliente = _cliente_com({"count": 1, "results": [DISPOSITIVO_BRUTO]})
    resultado = buscar_pagina(BASE, SEGREDO, cliente=cliente)  # type: ignore[arg-type]
    serializado = str(resultado)
    assert SEGREDO not in serializado


def test_caminho_inventario_e_somente_leitura() -> None:
    assert CAMINHO_INVENTARIO.startswith("/api/")
    for escrita in ("delete", "create", "sync", "import", "backup", "post", "put", "patch"):
        assert escrita not in CAMINHO_INVENTARIO.lower()
    for caminho in CAMINHOS.values():
        assert caminho.startswith("/api/")
        for escrita in ("delete", "create", "post", "put", "patch"):
            assert escrita not in caminho.lower()


def test_sanitizar_interface_e_variantes() -> None:
    assert sanitizar_interface("x") is None
    assert sanitizar_interface({"id": "i1"}) is None
    iface = sanitizar_interface(
        {
            "id": "iface-1",
            "name": "Gi0/1",
            "device": {"id": "dev-1"},
            "enabled": True,
            "mtu": 1500,
            "mac_address": "aa:bb:cc:dd:ee:ff",
            "type": {"label": "1000base-t"},
            "url": "https://nautobot.lab/secret",
        }
    )
    assert iface == InterfaceSanitizada(
        id="iface-1",
        name="Gi0/1",
        device_nautobot_id="dev-1",
        enabled=True,
        mtu=1500,
        mac_address="aa:bb:cc:dd:ee:ff",
        type_label="1000base-t",
    )
    assert "secret" not in str(iface)
    tipo_str = sanitizar_interface(
        {"id": "i2", "name": "lo", "type": "virtual", "device": "dev-2"}
    )
    assert tipo_str is not None
    assert tipo_str.type_label == "virtual"
    assert tipo_str.device_nautobot_id == "dev-2"


def test_sanitizar_ip_parent_e_assigned() -> None:
    assert sanitizar_ip({"id": 1}) is None
    via_parent = sanitizar_ip(
        {
            "id": "ip-1",
            "address": "10.0.0.10/24",
            "dns_name": "host.lab",
            "status": {"label": "Active"},
            "parent": {"device": {"id": "dev-9"}},
        }
    )
    assert via_parent == IpSanitizado(
        id="ip-1",
        address="10.0.0.10/24",
        status="Active",
        dns_name="host.lab",
        device_nautobot_id="dev-9",
    )
    via_assigned_device = sanitizar_ip(
        {
            "id": "ip-2",
            "display": "10.0.0.11/32",
            "assigned_object": {"object_type": "dcim.device", "id": "dev-8"},
        }
    )
    assert via_assigned_device is not None
    assert via_assigned_device.device_nautobot_id == "dev-8"
    via_assigned_iface = sanitizar_ip(
        {
            "id": "ip-3",
            "address": "10.0.0.12/32",
            "assigned_object": {"device": {"id": "dev-7"}},
        }
    )
    assert via_assigned_iface is not None
    assert via_assigned_iface.device_nautobot_id == "dev-7"


def test_sanitizar_rack_e_platform() -> None:
    assert sanitizar_rack({"id": "r1"}) is None
    rack = sanitizar_rack(
        {
            "id": "rack-1",
            "name": "R1",
            "location": {"name": "DC-A"},
            "status": {"value": "active"},
        }
    )
    assert rack == RackSanitizado(
        id="rack-1", name="R1", site="DC-A", status="active"
    )
    assert sanitizar_platform("x") is None
    plat = sanitizar_platform(
        {
            "id": "plat-1",
            "name": "ios",
            "manufacturer": {"name": "Cisco"},
        }
    )
    assert plat == PlatformSanitizada(
        id="plat-1", name="ios", manufacturer="Cisco"
    )


@pytest.mark.parametrize(
    ("resource", "bruto", "tipo"),
    [
        (
            "interfaces",
            {"id": "i1", "name": "eth0", "device": {"id": "d1"}, "enabled": False},
            InterfaceSanitizada,
        ),
        (
            "ip_addresses",
            {"id": "ip1", "address": "1.2.3.4/32", "parent": {"device": "d2"}},
            IpSanitizado,
        ),
        (
            "racks",
            {"id": "r1", "name": "R2", "site": {"name": "LAB"}},
            RackSanitizado,
        ),
        (
            "platforms",
            {"id": "p1", "name": "junos", "manufacturer": {"name": "Juniper"}},
            PlatformSanitizada,
        ),
    ],
)
def test_buscar_pagina_por_recurso(
    resource: str, bruto: dict[str, Any], tipo: type
) -> None:
    cliente_inst: ClienteFake | None = None
    esperado = CAMINHOS[resource]  # type: ignore[index]

    def fabrica(**_kwargs: object) -> ClienteFake:
        nonlocal cliente_inst
        cliente_inst = ClienteFake(
            RespostaFake(200, {"count": 1, "results": [bruto]})
        )
        return cliente_inst

    resultado = buscar_pagina(
        BASE,
        SEGREDO,
        offset=0,
        limit=10,
        resource=resource,  # type: ignore[arg-type]
        cliente=fabrica,  # type: ignore[arg-type]
    )
    assert resultado.erro_sanitizado is None
    assert resultado.resource == resource
    assert len(resultado.results) == 1
    assert isinstance(resultado.results[0], tipo)
    assert cliente_inst is not None
    assert cliente_inst.chamadas[0][1] == f"{BASE}{esperado}"
