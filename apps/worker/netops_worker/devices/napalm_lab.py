"""Motor NAPALM lab (0064): SSH real + getters por fixture.

Não é o driver ``ios``. O simulador SSH do lab autentica e executa, mas não
fala CLI IOS; por isso os getters devolvem fixture documentada.
"""

from __future__ import annotations

import os
from typing import Any

import paramiko

DRIVER_LAB = "lab_fixture"

# Alinhado ao SHOW_VERSION do servidor_ssh de teste (sem segredo).
FATOS_LAB: dict[str, Any] = {
    "hostname": "sim-iosxe",
    "fqdn": "sim-iosxe.lab",
    "vendor": "Cisco",
    "model": "IOS-XE-lab-fixture",
    "serial_number": "FGL12345678",
    "os_version": "17.9.1",
    "uptime": 3600,
    "interface_list": ["GigabitEthernet0/0", "GigabitEthernet0/1"],
}

INTERFACES_LAB: dict[str, Any] = {
    "GigabitEthernet0/0": {
        "is_up": True,
        "is_enabled": True,
        "description": "lab fixture",
        "last_flapped": -1.0,
        "speed": 1000,
        "mtu": 1500,
    },
    "GigabitEthernet0/1": {
        "is_up": False,
        "is_enabled": True,
        "description": "",
        "last_flapped": -1.0,
        "speed": 1000,
        "mtu": 1500,
    },
}


def motor_napalm_selecionado() -> str:
    return (os.environ.get("NETOPS_NAPALM_MOTOR") or "").strip().lower()


class LabNapalmDriver:
    """Protocolo mínimo do driver: open/close + getters usados pelo worker."""

    driver_name = DRIVER_LAB

    def __init__(
        self,
        hostname: str,
        username: str,
        password: str,
        timeout: int,
        optional_args: dict[str, Any],
    ) -> None:
        self.hostname = hostname
        self.username = username
        self.password = password
        self.timeout = timeout
        self.optional_args = optional_args
        self._client: paramiko.SSHClient | None = None

    def open(self) -> None:
        porta = int(self.optional_args.get("port", 22))
        arquivo = self.optional_args.get("alt_key_file")
        if not isinstance(arquivo, str) or not arquivo:
            raise RuntimeError("known_hosts ausente")
        cliente = paramiko.SSHClient()
        cliente.load_host_keys(arquivo)
        cliente.set_missing_host_key_policy(paramiko.RejectPolicy())
        # Autenticação real no simulador. Sem agent/keys locais.
        cliente.connect(
            self.hostname,
            port=porta,
            username=self.username,
            password=self.password,
            pkey=self.optional_args.get("pkey"),
            timeout=self.timeout,
            allow_agent=False,
            look_for_keys=False,
        )
        self._client = cliente

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None

    def get_facts(self) -> dict[str, Any]:
        return dict(FATOS_LAB)

    def get_interfaces(self) -> dict[str, Any]:
        return {nome: dict(dados) for nome, dados in INTERFACES_LAB.items()}

    def get_route_to(
        self,
        destination: str = "",
        protocol: str = "",
        longer: bool = False,
    ) -> dict[str, Any]:
        del protocol, longer
        if not destination:
            return {}
        return {
            destination: [
                {
                    "protocol": "static",
                    "current_active": True,
                    "last_active": True,
                    "age": 0,
                    "next_hop": "10.0.0.1",
                    "outgoing_interface": "GigabitEthernet0/0",
                    "selected_next_hop": True,
                    "preference": 1,
                    "inactive_reason": "",
                    "routing_table": "default",
                    "protocol_attributes": {},
                }
            ]
        }

    def get_bgp_neighbors(self) -> dict[str, Any]:
        # Vazio = sucesso no contrato 0052 (BGP inativo).
        return {}
