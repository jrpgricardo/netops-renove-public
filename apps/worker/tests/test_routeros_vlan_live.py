"""Testes do pré/pós-check live RouterOS bridge-vlan (somente GET / avaliação)."""

from __future__ import annotations

from typing import Literal
from unittest.mock import MagicMock, patch

import httpx

from netops_worker.devices.routeros_vlan_live import (
    ParamsBridgeVlan,
    avaliar_inventario,
    executar_live_precheck,
    parse_params,
)


def _params(
    *,
    bridge: str = "bridge",
    vlan_id: int = 3001,
    state: Literal["present", "absent"] = "present",
    tagged: tuple[str, ...] = ("ether2",),
    untagged: tuple[str, ...] = (),
    name: str | None = "lab-3001",
) -> ParamsBridgeVlan:
    return ParamsBridgeVlan(
        bridge=bridge,
        vlan_id=vlan_id,
        state=state,
        tagged=tagged,
        untagged=untagged,
        name=name,
    )


BRIDGES = [{"name": "bridge", ".id": "*0"}]
PORTS = [
    {"interface": "ether2", "bridge": "bridge", ".id": "*1"},
    {"interface": "ether3", "bridge": "bridge", ".id": "*2"},
    {"interface": "ether4", "bridge": "other", ".id": "*3"},
]


def test_parse_params_ok() -> None:
    p = parse_params(
        {
            "bridge": "bridge",
            "vlan_id": 3000,
            "state": "present",
            "tagged": ["ether2"],
            "name": "x",
        },
    )
    assert isinstance(p, ParamsBridgeVlan)
    assert p.vlan_id == 3000


def test_parse_params_present_sem_nome() -> None:
    assert parse_params(
        {
            "bridge": "bridge-lab",
            "vlan_id": 3000,
            "state": "present",
            "tagged": ["ether2"],
            "untagged": [],
        },
    ) == "parametro_invalido_lab_routeros_vlan"


def test_parse_params_probe_sc134_com_nome() -> None:
    p = parse_params(
        {
            "bridge": "bridge-lab",
            "vlan_id": 3000,
            "state": "present",
            "tagged": ["ether2"],
            "untagged": [],
            "name": "sc134-lab-baseline",
        },
    )
    assert isinstance(p, ParamsBridgeVlan)
    assert p.name == "sc134-lab-baseline"


def test_parse_params_vlan_fora_faixa() -> None:
    assert parse_params(
        {"bridge": "b", "vlan_id": 99, "state": "absent", "tagged": []},
    ) == "routeros_vlan_id_invalido"


def test_avaliar_bridge_ausente() -> None:
    ok, codigo, _ = avaliar_inventario([], PORTS, [], _params(), "pre")
    assert ok is False
    assert codigo == "routeros_bridge_ausente"


def test_avaliar_iface_ausente() -> None:
    ok, codigo, _ = avaliar_inventario(
        BRIDGES, PORTS, [], _params(tagged=("ether99",)), "pre",
    )
    assert ok is False
    assert codigo == "routeros_interface_ausente"


def test_avaliar_iface_outra_bridge() -> None:
    ok, codigo, _ = avaliar_inventario(
        BRIDGES, PORTS, [], _params(tagged=("ether4",)), "pre",
    )
    assert ok is False
    assert codigo == "interface_fora_da_bridge"


def test_avaliar_present_vazio_ok() -> None:
    ok, codigo, summary = avaliar_inventario(BRIDGES, PORTS, [], _params(), "pre")
    assert ok is True
    assert codigo is None
    assert summary["bridge_present"] is True


def test_avaliar_present_idempotente() -> None:
    vlans = [
        {
            "bridge": "bridge",
            "vlan-ids": "3001",
            "tagged": ["ether2"],
            "untagged": [],
            "comment": "lab-3001",
        },
    ]
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, vlans, _params(), "pre")
    assert ok is True
    assert codigo is None


def test_avaliar_present_conflito() -> None:
    vlans = [
        {
            "bridge": "bridge",
            "vlan-ids": "3001",
            "tagged": ["ether2", "ether3"],
            "untagged": [],
        },
    ]
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, vlans, _params(), "pre")
    assert ok is False
    assert codigo == "routeros_vlan_conflito"


def test_avaliar_nome_colisao() -> None:
    vlans = [
        {
            "bridge": "bridge",
            "vlan-ids": "3002",
            "tagged": ["ether3"],
            "comment": "lab-3001",
        },
    ]
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, vlans, _params(), "pre")
    assert ok is False
    assert codigo == "nome_colisao"


def test_avaliar_ambigua() -> None:
    vlans = [
        {"bridge": "bridge", "vlan-ids": "3001", "tagged": ["ether2"]},
        {"bridge": "bridge", "vlan-ids": "3001", "tagged": ["ether3"]},
    ]
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, vlans, _params(), "pre")
    assert ok is False
    assert codigo == "bridge_vlan_ambigua"


def test_avaliar_post_present_ok() -> None:
    vlans = [
        {
            "bridge": "bridge",
            "vlan-ids": "3001",
            "tagged": ["ether2"],
            "untagged": [],
        },
    ]
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, vlans, _params(), "post")
    assert ok is True
    assert codigo is None


def test_avaliar_post_present_divergente() -> None:
    ok, codigo, _ = avaliar_inventario(BRIDGES, PORTS, [], _params(), "post")
    assert ok is False
    assert codigo == "pos_checagem_divergente_routeros_vlan"


def test_avaliar_post_absent_ok() -> None:
    ok, codigo, _ = avaliar_inventario(
        BRIDGES, PORTS, [], _params(state="absent", name=None, tagged=()), "post",
    )
    assert ok is True


def test_avaliar_absent_pre_compartilhada() -> None:
    vlans = [
        {
            "bridge": "bridge",
            "vlan-ids": "3001",
            "tagged": ["ether2", "ether3"],
            "untagged": [],
        },
    ]
    ok, codigo, _ = avaliar_inventario(
        BRIDGES,
        PORTS,
        vlans,
        _params(state="absent", name=None, tagged=("ether2",)),
        "pre",
    )
    assert ok is False
    assert codigo == "routeros_vlan_conflito"


def _resposta(status: int, corpo: object) -> httpx.Response:
    return httpx.Response(status, json=corpo)


def test_executar_live_auth_failure() -> None:
    with (
        patch("netops_worker.devices.routeros_vlan_live._fingerprint_tls", return_value="abc"),
        patch("httpx.Client") as client_cls,
    ):
        cliente = MagicMock()
        client_cls.return_value.__enter__.return_value = cliente
        cliente.get.return_value = _resposta(401, {"detail": "no"})
        r = executar_live_precheck(
            host="10.0.0.1",
            port=443,
            auth_method="https_basic",
            secret={"username": "u", "password": "p"},
            known_fingerprint=None,
            phase="pre",
            params_raw={
                "bridge": "bridge",
                "vlan_id": 3001,
                "state": "present",
                "tagged": ["ether2"],
                "name": "lab-3001",
            },
        )
    assert r.ok is False
    assert r.codigo == "routeros_acesso_admin_falhou"


def test_executar_live_host_identity() -> None:
    with patch(
        "netops_worker.devices.routeros_vlan_live._fingerprint_tls",
        return_value="observed",
    ):
        r = executar_live_precheck(
            host="10.0.0.1",
            port=443,
            auth_method="https_basic",
            secret={"username": "u", "password": "p"},
            known_fingerprint="expected",
            phase="pre",
            params_raw={
                "bridge": "bridge",
                "vlan_id": 3001,
                "state": "present",
                "tagged": ["ether2"],
                "name": "lab-3001",
            },
        )
    assert r.ok is False
    assert r.codigo == "routeros_host_identity_divergente"


def test_executar_live_pin_nao_observavel_nao_autentica() -> None:
    with (
        patch(
            "netops_worker.devices.routeros_vlan_live._fingerprint_tls",
            return_value=None,
        ),
        patch("httpx.Client") as client_cls,
    ):
        r = executar_live_precheck(
            host="10.0.0.1",
            port=443,
            auth_method="https_basic",
            secret={"username": "u", "password": "p"},
            known_fingerprint="expected",
            phase="pre",
            params_raw={
                "bridge": "bridge",
                "vlan_id": 3001,
                "state": "present",
                "tagged": ["ether2"],
                "name": "lab-3001",
            },
        )
    assert r.ok is False
    assert r.codigo == "routeros_host_identity_divergente"
    assert r.summary.get("host_identity_ok") is False
    client_cls.assert_not_called()


def test_executar_live_sucesso_via_gets() -> None:
    def get_side_effect(url: str, auth: object = None) -> httpx.Response:  # noqa: ARG001
        if url.endswith("/rest/system/resource"):
            return _resposta(200, {"board-name": "sim"})
        if url.endswith("/rest/interface/bridge"):
            return _resposta(200, BRIDGES)
        if url.endswith("/rest/interface/bridge/port"):
            return _resposta(200, PORTS)
        if "/rest/interface/bridge/vlan" in url:
            return _resposta(200, [])
        return _resposta(404, {})

    with (
        patch("netops_worker.devices.routeros_vlan_live._fingerprint_tls", return_value="fp"),
        patch("httpx.Client") as client_cls,
    ):
        cliente = MagicMock()
        client_cls.return_value.__enter__.return_value = cliente
        cliente.get.side_effect = get_side_effect
        r = executar_live_precheck(
            host="10.0.0.1",
            port=443,
            auth_method="https_basic",
            secret={"username": "u", "password": "p"},
            known_fingerprint="fp",
            phase="pre",
            params_raw={
                "bridge": "bridge",
                "vlan_id": 3001,
                "state": "present",
                "tagged": ["ether2"],
                "name": "lab-3001",
            },
        )
    assert r.ok is True
    assert r.codigo is None
    assert r.summary.get("host_identity_ok") is True
