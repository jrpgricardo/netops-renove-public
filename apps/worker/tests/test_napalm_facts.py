"""get_facts e get_interfaces. O pin usa o driver real, sem abrir conexão."""

from __future__ import annotations

import hashlib
from importlib.metadata import version

import napalm
import paramiko

from netops_worker.devices import napalm_facts


class _Driver:
    def __init__(self) -> None:
        self.fechou = False
        self.falha: BaseException | None = None
        self.interfaces: dict[str, object] = {}
        self.fatos = {
            "hostname": "lab-01",
            "fqdn": "lab-01.lab",
            "vendor": "Cisco",
            "model": "IOSv",
            "serial_number": "SN1",
            "os_version": "15.2",
            "uptime": 90,
            "interface_list": ["Gi0/0", 12],
        }

    def open(self) -> None:
        if self.falha:
            raise self.falha

    def close(self) -> None:
        self.fechou = True

    def get_facts(self) -> dict[str, object]:
        return self.fatos

    def get_interfaces(self) -> dict[str, object]:
        return self.interfaces


def _observar(_host: str, _port: int, _timeout: int) -> tuple[object, str]:
    return (object(), "aa")


def _gravar(*_args: object) -> None:
    return None


def test_normaliza_fatos_e_fecha() -> None:
    driver = _Driver()

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar(
        "10.0.0.1",
        22,
        "ios-xe",
        "ssh_password",
        {"username": "ro", "password": "x"},
        "aa",
        2000,
        abrir=abrir,
        observar=_observar,
        gravar=_gravar,
    )
    assert resultado.outcome == "sucesso"
    assert resultado.hostname == "lab-01"
    assert resultado.uptime_seconds == 90
    assert resultado.interface_names == ["Gi0/0"]
    assert driver.fechou is True


def test_falha_de_autenticacao_sanitizada_e_fecha() -> None:
    driver = _Driver()
    driver.falha = paramiko.AuthenticationException("password visivel")

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar(
        "10.0.0.1",
        22,
        "ios-xe",
        "ssh_password",
        {"username": "ro", "password": "x"},
        "aa",
        2000,
        abrir=abrir,
        observar=_observar,
        gravar=_gravar,
    )
    assert resultado.outcome == "falha"
    assert resultado.sanitized_error == "autenticacao_recusada"
    assert "visivel" not in (resultado.sanitized_error or "")
    assert driver.fechou is True


def test_plataforma_nao_suportada_nao_abre() -> None:
    chamado = False

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        nonlocal chamado
        chamado = True
        return _Driver()

    resultado = napalm_facts.coletar(
        "10.0.0.1",
        22,
        "iol",
        "ssh_password",
        {"username": "ro", "password": "x"},
        "aa",
        2000,
        abrir=abrir,
        observar=_observar,
    )
    assert resultado.sanitized_error == "plataforma_nao_suportada"
    assert chamado is False


def test_fecha_mesmo_quando_get_facts_falha() -> None:
    driver = _Driver()

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    def estoura() -> dict[str, object]:
        raise ConnectionError("host interno")

    driver.get_facts = estoura  # type: ignore[method-assign]
    resultado = napalm_facts.coletar(
        "10.0.0.1",
        22,
        "ios-xe",
        "ssh_password",
        {"username": "ro", "password": "x"},
        "aa",
        2000,
        abrir=abrir,
        observar=_observar,
        gravar=_gravar,
    )
    assert resultado.sanitized_error == "conexao_falhou"
    assert "interno" not in (resultado.sanitized_error or "")
    assert driver.fechou is True


def test_argumentos_mantem_verificacao() -> None:
    args = napalm_facts.argumentos_ssh(22, 5, "chaves", None)
    assert args["ssh_strict"] is True
    assert args["transport"] == "ssh"
    assert args["force_no_enable"] is True


def test_pacote_carrega_driver_ios_sem_conectar() -> None:
    assert version("napalm") == "5.2.0"
    fabrica = napalm.get_network_driver("ios")
    driver = fabrica("127.0.0.1", "ro", "nao-usado", 1, {"transport": "ssh"})
    assert type(driver).__name__ == "IOSDriver"
    assert driver.device is None


def test_pin_chega_ao_known_hosts_do_netmiko(tmp_path) -> None:  # type: ignore[no-untyped-def]
    chave = paramiko.RSAKey.generate(2048)
    pin = hashlib.sha256(chave.asbytes()).hexdigest()
    caminho = tmp_path / "hosts"
    napalm_facts.gravar_known_hosts("10.0.0.8", 22, chave, str(caminho))
    args = napalm_facts.argumentos_ssh(22, 5, str(caminho), None)

    driver = napalm.get_network_driver("ios")("10.0.0.8", "ro", "x", 1, args)
    assert driver.device is None
    assert driver.force_no_enable is True
    recebidos = driver.netmiko_optional_args
    assert recebidos["ssh_strict"] is True
    assert recebidos["alt_host_keys"] is True
    assert recebidos["system_host_keys"] is False
    assert recebidos["alt_key_file"] == str(caminho)

    cliente = paramiko.SSHClient()
    cliente.load_host_keys(recebidos["alt_key_file"])
    cliente.set_missing_host_key_policy(paramiko.RejectPolicy())
    carregada = cliente.get_host_keys().lookup("10.0.0.8")[chave.get_name()]
    assert hashlib.sha256(carregada.asbytes()).hexdigest() == pin
    assert carregada != paramiko.RSAKey.generate(2048)
    assert cliente.get_host_keys().lookup("10.9.9.9") is None


def test_interfaces_normalizadas_sem_get_facts() -> None:
    driver = _Driver()
    driver.fatos = {}
    chamou_facts = False

    def get_facts() -> dict[str, object]:
        nonlocal chamou_facts
        chamou_facts = True
        return {}

    driver.get_facts = get_facts  # type: ignore[method-assign]
    driver.interfaces = {
        "Gi0/0": {"is_up": True, "is_enabled": False, "description": "uplink", "speed": 1000},
        "Gi0/1": {"is_up": False},
    }

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_interfaces(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"username": "ro", "password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert chamou_facts is False
    assert resultado.outcome == "sucesso"
    assert resultado.source == "get_interfaces"
    assert resultado.interfaces == [
        {
            "name": "Gi0/0",
            "is_up": True,
            "is_enabled": False,
            "description": "uplink",
            "last_flapped": None,
            "speed": 1000.0,
            "mtu": None,
            "mac_address": None,
        },
        {
            "name": "Gi0/1",
            "is_up": False,
            "is_enabled": None,
            "description": None,
            "last_flapped": None,
            "speed": None,
            "mtu": None,
            "mac_address": None,
        },
    ]
    assert driver.fechou is True


def test_interfaces_falha_sanitizada_e_fecha() -> None:
    driver = _Driver()
    driver.falha = paramiko.AuthenticationException("senha no texto")

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_interfaces(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"username": "ro", "password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.sanitized_error == "autenticacao_recusada"
    assert "senha" not in (resultado.sanitized_error or "")
    assert driver.fechou is True


def test_interfaces_plataforma_nao_suportada() -> None:
    chamado = False

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        nonlocal chamado
        chamado = True
        return _Driver()

    resultado = napalm_facts.coletar_interfaces(
        "10.0.0.1", 22, "iol", "ssh_password",
        {"username": "ro", "password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.sanitized_error == "plataforma_nao_suportada"
    assert chamado is False


def test_rotas_normalizadas_e_prefixo_canonico() -> None:
    driver = _Driver()
    visto: dict[str, object] = {}

    def get_route_to(
        destination: str = "", protocol: str = "", longer: bool = False,
    ) -> dict[str, object]:
        visto["destination"] = destination
        visto["longer"] = longer
        return {
            "10.0.0.0/24": [{
                "protocol": "bgp",
                "next_hop": "10.0.0.2",
                "current_active": True,
                "protocol_attributes": {
                    "remote_as": 65000,
                    "remote_address": "nao-documentado",
                    "communities": ["65000:1"],
                },
            }],
        }

    driver.get_route_to = get_route_to  # type: ignore[attr-defined]

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_rotas(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"username": "ro", "password": "x"}, "aa", 2000, "10.0.0.1/24",
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.outcome == "sucesso"
    assert resultado.source == "get_route_to"
    assert visto["destination"] == "10.0.0.0/24"
    assert visto["longer"] is False
    assert resultado.routes is not None
    assert resultado.routes[0]["next_hop"] == "10.0.0.2"
    assert resultado.routes[0]["age"] is None
    atributos = resultado.routes[0]["protocol_attributes"]
    assert isinstance(atributos, dict)
    assert "remote_address" not in atributos
    assert driver.fechou is True


def test_rota_sem_prefixo_nao_abre() -> None:
    def observar(*_args: object) -> None:
        raise AssertionError("nao observar")

    resultado = napalm_facts.coletar_rotas(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"password": "x"}, "aa", 2000, "show running",
        observar=observar,
    )
    assert resultado.outcome == "capacidade_nao_suportada"
    assert resultado.sanitized_error == "capacidade_nao_suportada"


def test_rota_texto_do_driver_nao_e_sucesso() -> None:
    driver = _Driver()

    def get_route_to(**_kwargs: object) -> str:
        return "Please specify a valid destination!"

    driver.get_route_to = get_route_to  # type: ignore[attr-defined]

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_rotas(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"password": "x"}, "aa", 2000, "10.0.0.0/24",
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.outcome == "capacidade_nao_suportada"
    assert "Please" not in (resultado.sanitized_error or "")
    assert driver.fechou is True


def test_vizinhos_bgp_sem_chamar_lldp_nem_facts() -> None:
    driver = _Driver()

    def proibido(*_args: object, **_kwargs: object) -> dict[str, object]:
        raise AssertionError("getter indevido")

    driver.get_facts = proibido  # type: ignore[method-assign]
    driver.get_lldp_neighbors = proibido  # type: ignore[attr-defined]
    driver.get_bgp_neighbors = lambda: {  # type: ignore[attr-defined]
        "global": {
            "router_id": "10.0.0.1",
            "peers": {"10.0.0.2": {"remote_as": 65001, "is_up": True, "description": "interno"}},
        },
    }

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_vizinhos(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.source == "get_bgp_neighbors"
    assert resultado.neighbors is not None
    assert resultado.neighbors[0]["peer"] == "10.0.0.2"
    assert resultado.neighbors[0]["local_as"] is None
    assert resultado.neighbors[0]["address_families"] is None
    assert driver.fechou is True


def test_vizinhos_lldp_quando_bgp_vem_vazio() -> None:
    driver = _Driver()
    driver.get_bgp_neighbors = lambda: {"global": {"peers": {}}}  # type: ignore[attr-defined]
    driver.get_lldp_neighbors = lambda: {  # type: ignore[attr-defined]
        "Gi0/0": [{"hostname": "core-01", "port": "Gi0/1"}],
    }

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_vizinhos(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.source == "get_lldp_neighbors"
    assert resultado.neighbors is not None
    assert resultado.neighbors[0]["name"] == "core-01"
    assert resultado.neighbors[0]["remote"] == "Gi0/1"
    assert driver.fechou is True


def test_vizinho_falha_sanitizada_e_fecha() -> None:
    driver = _Driver()
    driver.falha = paramiko.AuthenticationException("segredo no texto")

    def abrir(*_args: object, **_kwargs: object) -> _Driver:
        return driver

    resultado = napalm_facts.coletar_vizinhos(
        "10.0.0.1", 22, "ios-xe", "ssh_password",
        {"password": "x"}, "aa", 2000,
        abrir=abrir, observar=_observar, gravar=_gravar,
    )
    assert resultado.outcome == "falha"
    assert resultado.sanitized_error == "autenticacao_recusada"
    assert "segredo" not in (resultado.sanitized_error or "")
    assert driver.fechou is True
