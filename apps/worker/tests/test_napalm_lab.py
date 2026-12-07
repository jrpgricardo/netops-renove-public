"""0064 · Motor NAPALM lab_fixture com SSH real no simulador."""

from __future__ import annotations

import importlib
import socket
import sys
import threading
import time
from pathlib import Path

import pytest

from netops_worker.devices import napalm_facts
from netops_worker.devices.napalm_lab import DRIVER_LAB, motor_napalm_selecionado
from netops_worker.devices.ssh_trusted import obter_chave_remota

_SIM = Path(__file__).resolve().parents[3] / "deploy/compose/tests/simuladores/devices"
sys.path.insert(0, str(_SIM))
_servidor_ssh = importlib.import_module("servidor_ssh")
ModoSSH = _servidor_ssh.ModoSSH
gerar_chave = _servidor_ssh.gerar_chave
iniciar = _servidor_ssh.iniciar


def _porta_livre() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.fixture()
def sim_ssh(tmp_path: Path) -> tuple[int, str]:
    """Sobe sim success; devolve (porta, fingerprint sha256)."""
    porta = _porta_livre()
    chave = gerar_chave(str(tmp_path / "host.key"))
    modo = ModoSSH("success", porta)
    threading.Thread(target=iniciar, args=(modo, chave), daemon=True).start()
    fp: str | None = None
    for _ in range(40):
        remoto = obter_chave_remota("127.0.0.1", porta, 0.5)
        if remoto is not None:
            fp = remoto[1]
            break
        time.sleep(0.05)
    assert fp is not None
    return porta, fp


def test_motor_selecionado(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("NETOPS_NAPALM_MOTOR", raising=False)
    assert motor_napalm_selecionado() == ""
    monkeypatch.setenv("NETOPS_NAPALM_MOTOR", "lab_fixture")
    assert motor_napalm_selecionado() == "lab_fixture"


def test_lab_fixture_coleta_fatos_no_sim(
    monkeypatch: pytest.MonkeyPatch,
    sim_ssh: tuple[int, str],
) -> None:
    porta, fp = sim_ssh
    monkeypatch.setenv("NETOPS_NAPALM_MOTOR", "lab_fixture")
    resultado = napalm_facts.coletar(
        "127.0.0.1",
        porta,
        "ios-xe",
        "ssh_password",
        {"username": "admin", "password": "segredo-valido"},
        fp,
        5000,
    )
    assert resultado.outcome == "sucesso"
    assert resultado.driver == DRIVER_LAB
    assert resultado.hostname == "sim-iosxe"
    assert resultado.serial_number == "FGL12345678"
    assert "GigabitEthernet0/0" in (resultado.interface_names or [])


def test_lab_fixture_auth_falha(
    monkeypatch: pytest.MonkeyPatch,
    sim_ssh: tuple[int, str],
) -> None:
    porta, fp = sim_ssh
    monkeypatch.setenv("NETOPS_NAPALM_MOTOR", "lab_fixture")
    resultado = napalm_facts.coletar(
        "127.0.0.1",
        porta,
        "ios-xe",
        "ssh_password",
        {"username": "admin", "password": "errada"},
        fp,
        5000,
    )
    assert resultado.outcome == "falha"
    assert resultado.sanitized_error == "autenticacao_recusada"


def test_lab_fixture_interfaces_e_rotas(
    monkeypatch: pytest.MonkeyPatch,
    sim_ssh: tuple[int, str],
) -> None:
    porta, fp = sim_ssh
    monkeypatch.setenv("NETOPS_NAPALM_MOTOR", "lab_fixture")
    ifaces = napalm_facts.coletar_interfaces(
        "127.0.0.1",
        porta,
        "ios-xe",
        "ssh_password",
        {"username": "admin", "password": "segredo-valido"},
        fp,
        5000,
    )
    assert ifaces.outcome == "sucesso"
    assert ifaces.driver == DRIVER_LAB
    assert ifaces.interfaces and len(ifaces.interfaces) >= 1

    rotas = napalm_facts.coletar_rotas(
        "127.0.0.1",
        porta,
        "ios-xe",
        "ssh_password",
        {"username": "admin", "password": "segredo-valido"},
        fp,
        5000,
        "10.0.0.0/24",
    )
    assert rotas.outcome == "sucesso"
    assert rotas.driver == DRIVER_LAB
    assert rotas.routes and rotas.routes[0]["destination"] == "10.0.0.0/24"

    viz = napalm_facts.coletar_vizinhos(
        "127.0.0.1",
        porta,
        "ios-xe",
        "ssh_password",
        {"username": "admin", "password": "segredo-valido"},
        fp,
        5000,
    )
    assert viz.outcome == "sucesso"
    assert viz.neighbors == []
