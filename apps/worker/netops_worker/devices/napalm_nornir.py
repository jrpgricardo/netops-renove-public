"""Conjunto somente-leitura. O inventário é a lista já autorizada pelo NetOps.

Nornir só agenda. Quem abre e fecha a sessão é a coleta NAPALM, um dispositivo
por vez. Falha de autenticação não é repetida.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

from nornir.core import Nornir
from nornir.core.inventory import Defaults, Groups, Host, Hosts, Inventory
from nornir.core.task import Result, Task
from nornir.plugins.runners import SerialRunner, ThreadedRunner

from netops_worker.devices.napalm_facts import (
    coletar,
    coletar_interfaces,
    coletar_rotas,
    coletar_vizinhos,
)

LIMITE_DISPOSITIVOS = 8
GETTERS = frozenset({"facts", "interfaces", "routes", "neighbors"})


@dataclass
class AlvoColeta:
    device_id: str
    platform_id: str
    address: str
    port: int
    auth_method: str
    secret: dict[str, str]
    known_fingerprint: str | None
    timeout_ms: int


def trabalhadores(ambiente: dict[str, str] | None = None) -> int:
    bruto = (ambiente if ambiente is not None else os.environ).get("NAPALM_COLETA_WORKERS", "1")
    try:
        valor = int(bruto)
    except (TypeError, ValueError):
        return 1
    if valor < 1:
        return 1
    return min(valor, 4)


def _runner(quantidade: int) -> SerialRunner | ThreadedRunner:
    if quantidade == 1:
        return SerialRunner()
    return ThreadedRunner(num_workers=quantidade)


def _resumo(origem: str, resultado: Any) -> dict[str, Any]:
    corpo: dict[str, Any] = {
        "outcome": resultado.outcome,
        "sanitized_error": resultado.sanitized_error,
        "source": origem,
        "driver": resultado.driver,
    }
    for campo in ("routes", "neighbors", "interfaces"):
        if getattr(resultado, campo, None) is not None:
            corpo[campo] = getattr(resultado, campo)
    if origem == "get_facts":
        corpo["facts"] = {
            "hostname": getattr(resultado, "hostname", None),
            "fqdn": getattr(resultado, "fqdn", None),
            "vendor": getattr(resultado, "vendor", None),
            "model": getattr(resultado, "model", None),
            "serial_number": getattr(resultado, "serial_number", None),
            "os_version": getattr(resultado, "os_version", None),
            "uptime_seconds": getattr(resultado, "uptime_seconds", None),
            "interface_names": getattr(resultado, "interface_names", None) or [],
        }
    return corpo


def executar_conjunto(
    alvos: list[AlvoColeta],
    getter: str,
    prefixo: str = "",
    quantidade: int | None = None,
    funcoes: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    if getter not in GETTERS:
        raise ValueError("getter_invalido")
    if len(alvos) > LIMITE_DISPOSITIVOS:
        raise ValueError("limite_excedido")
    chamadas = funcoes or {
        "facts": coletar,
        "interfaces": coletar_interfaces,
        "routes": coletar_rotas,
        "neighbors": coletar_vizinhos,
    }
    hosts = Hosts()
    for alvo in alvos:
        hosts[alvo.device_id] = Host(
            name=alvo.device_id,
            hostname=alvo.address,
            data={"alvo": alvo},
        )
    nornir = Nornir(
        inventory=Inventory(hosts=hosts, groups=Groups(), defaults=Defaults()),
        runner=_runner(quantidade if quantidade is not None else trabalhadores()),
    )

    def tarefa(task: Task) -> Result:
        alvo: AlvoColeta = task.host.data["alvo"]
        comum = (
            alvo.address, alvo.port, alvo.platform_id, alvo.auth_method, alvo.secret,
            alvo.known_fingerprint, alvo.timeout_ms,
        )
        if getter == "routes":
            resultado = chamadas["routes"](*comum, prefixo)
            origem = "get_route_to"
        elif getter == "neighbors":
            resultado = chamadas["neighbors"](*comum)
            origem = getattr(resultado, "source", None) or "get_bgp_neighbors"
        elif getter == "interfaces":
            resultado = chamadas["interfaces"](*comum)
            origem = "get_interfaces"
        else:
            resultado = chamadas["facts"](*comum)
            origem = "get_facts"
        return Result(
            host=task.host,
            failed=resultado.outcome == "falha",
            result=_resumo(origem, resultado),
        )

    try:
        agregado = nornir.run(task=tarefa, raise_on_error=False)
    finally:
        nornir.close_connections(on_good=True, on_failed=True)
    saida = []
    for alvo in alvos:
        item = agregado[alvo.device_id]
        corpo = item[0].result if item else None
        if not isinstance(corpo, dict):
            corpo = {
                "outcome": "falha",
                "sanitized_error": "coleta_falhou",
                "source": getter,
                "driver": None,
            }
        saida.append({"device_id": alvo.device_id, **corpo})
    return saida
