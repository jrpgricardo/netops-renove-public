"""Drivers community NAPALM — fortios/ros sem abrir sessão de rede."""

from __future__ import annotations

from importlib.metadata import version

import napalm
import pytest

from netops_worker.devices import napalm_facts


def test_mapa_drivers_fortios_e_routeros() -> None:
    assert napalm_facts.DRIVER_POR_PLATAFORMA["fortios"] == "fortios"
    assert napalm_facts.DRIVER_POR_PLATAFORMA["routeros"] == "ros"
    assert napalm_facts.driver_para_plataforma("fortios") == "fortios"
    assert napalm_facts.driver_para_plataforma("routeros") == "ros"


def _driver_comunitario(pacote: str, versao_esperada: str, nome_driver: str) -> object:
    """Resolve o driver community sem abrir sessão de rede.

    Skip só quando o pacote/driver não importa (ImportError ou o
    ModuleImportError do NAPALM, que não herda de ImportError). Após
    `pip install -e '.[test]'` o caminho preferido é passar.
    """
    try:
        assert version(pacote) == versao_esperada
        return napalm.get_network_driver(nome_driver)
    except ImportError as exc:
        pytest.skip(f"{pacote} indisponível neste ambiente (ImportError): {exc}")
    except Exception as exc:  # noqa: BLE001 — ModuleImportError do napalm
        if type(exc).__name__ != "ModuleImportError":
            raise
        pytest.skip(f"{pacote} indisponível neste ambiente (ModuleImportError): {exc}")


def test_pacote_carrega_driver_fortios_sem_conectar() -> None:
    fabrica = _driver_comunitario("napalm-fortios", "0.4.1", "fortios")
    assert callable(fabrica)
    assert getattr(fabrica, "__name__", "") in {"FortiOSDriver", "fortios"}


def test_pacote_carrega_driver_ros_sem_conectar() -> None:
    fabrica = _driver_comunitario("napalm-ros", "1.6.1", "ros")
    assert callable(fabrica)
    assert getattr(fabrica, "__name__", "") == "ROSDriver"
    # Instantiation must not open a network session.
    driver = fabrica("127.0.0.1", "ro", "nao-usado", 1, {})
    assert type(driver).__name__ == "ROSDriver"
