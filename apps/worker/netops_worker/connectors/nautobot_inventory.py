"""Leitura paginada do inventário Nautobot (Incremento 3 + PRD aceitação, somente GET).

**Uma página por chamada, e nada além de GET.** Não há caminho de escrita,
importação em massa nem mutação no Nautobot neste módulo — a ausência é
verificada por teste de contrato, não declarada.

**O segredo chega, é usado e some.** Ele entra no cabeçalho da requisição e
morre com o quadro de pilha. O que atravessa a fronteira de volta é inventário
**já sanitizado**: apenas os campos declarados, sem URL interna, sem corpo cru.

Recursos GET suportados (PRD § inventário ampliado):
`devices`, `interfaces`, `ip_addresses`, `racks`, `platforms`.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Final, Literal

import httpx

from .check import _cabecalho, contexto_tls_egress
from .classify import Estado, classificar_excecao
from .sanitize import sanitizar

RecursoInventario = Literal[
    "devices",
    "interfaces",
    "ip_addresses",
    "racks",
    "platforms",
]

CAMINHO_INVENTARIO: Final = "/api/dcim/devices/"
CAMINHOS: Final[dict[RecursoInventario, str]] = {
    "devices": "/api/dcim/devices/",
    "interfaces": "/api/dcim/interfaces/",
    "ip_addresses": "/api/ipam/ip-addresses/",
    "racks": "/api/dcim/racks/",
    "platforms": "/api/dcim/platforms/",
}

TIMEOUT_PADRAO_MS: Final = 5_000
LIMITE_PADRAO: Final = 50
LIMITE_MAXIMO: Final = 500


@dataclass(frozen=True)
class DispositivoSanitizado:
    """Campos permitidos que atravessam a fronteira mTLS."""

    id: str
    name: str
    serial: str | None
    primary_ip: str | None
    site: str | None
    manufacturer: str | None
    model: str | None
    status: str | None
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class InterfaceSanitizada:
    id: str
    name: str
    device_nautobot_id: str | None
    enabled: bool | None
    mtu: int | None
    mac_address: str | None
    type_label: str | None


@dataclass(frozen=True)
class IpSanitizado:
    id: str
    address: str
    status: str | None
    dns_name: str | None
    device_nautobot_id: str | None


@dataclass(frozen=True)
class RackSanitizado:
    id: str
    name: str
    site: str | None
    status: str | None


@dataclass(frozen=True)
class PlatformSanitizada:
    id: str
    name: str
    manufacturer: str | None


ItemSanitizado = (
    DispositivoSanitizado
    | InterfaceSanitizada
    | IpSanitizado
    | RackSanitizado
    | PlatformSanitizada
)


@dataclass(frozen=True)
class ResultadoInventario:
    """Página de inventário ou falha classificada. Nunca os dois ao mesmo tempo."""

    count: int | None = None
    results: tuple[ItemSanitizado, ...] = ()
    next_offset: int | None = None
    estado: Estado | None = None
    duracao_ms: int | None = None
    erro_sanitizado: str | None = None
    resource: RecursoInventario = "devices"


def _nome_aninhado(valor: Any) -> str | None:
    if isinstance(valor, dict):
        nome = valor.get("name")
        if isinstance(nome, str) and nome:
            return nome
    return None


def _id_aninhado(valor: Any) -> str | None:
    if isinstance(valor, dict):
        item_id = valor.get("id")
        if isinstance(item_id, str) and item_id:
            return item_id
    if isinstance(valor, str) and valor:
        return valor
    return None


def _endereco_ip(valor: Any) -> str | None:
    if not isinstance(valor, dict):
        return None
    for chave in ("display", "address", "host"):
        texto = valor.get(chave)
        if isinstance(texto, str) and texto:
            return texto.split("/")[0].strip() or None
    return None


def _tipo_dispositivo(valor: Any) -> tuple[str | None, str | None]:
    if not isinstance(valor, dict):
        return None, None
    fabricante = _nome_aninhado(valor.get("manufacturer"))
    modelo = valor.get("model")
    modelo_txt = modelo if isinstance(modelo, str) and modelo else None
    return fabricante, modelo_txt


def _status_dispositivo(valor: Any) -> str | None:
    if isinstance(valor, dict):
        rotulo = valor.get("label") or valor.get("value")
        if isinstance(rotulo, str) and rotulo:
            return rotulo
    if isinstance(valor, str) and valor:
        return valor
    return None


def _tags(valor: Any) -> tuple[str, ...]:
    if not isinstance(valor, list):
        return ()
    nomes: list[str] = []
    for item in valor:
        if isinstance(item, str) and item.strip():
            nomes.append(item.strip()[:64])
        elif isinstance(item, dict):
            nome = item.get("name") or item.get("slug")
            if isinstance(nome, str) and nome.strip():
                nomes.append(nome.strip()[:64])
        if len(nomes) >= 32:
            break
    return tuple(nomes)


def sanitizar_dispositivo(bruto: Any) -> DispositivoSanitizado | None:
    """Extrai somente os campos declarados. O resto é descartado na origem."""
    if not isinstance(bruto, dict):
        return None
    device_id = bruto.get("id")
    nome = bruto.get("name")
    if not isinstance(device_id, str) or not device_id:
        return None
    if not isinstance(nome, str) or not nome:
        return None

    serial = bruto.get("serial")
    fabricante, modelo = _tipo_dispositivo(bruto.get("device_type"))
    return DispositivoSanitizado(
        id=device_id,
        name=nome,
        serial=serial if isinstance(serial, str) and serial else None,
        primary_ip=_endereco_ip(bruto.get("primary_ip")),
        site=_nome_aninhado(bruto.get("site")),
        manufacturer=fabricante,
        model=modelo,
        status=_status_dispositivo(bruto.get("status")),
        tags=_tags(bruto.get("tags")),
    )


def sanitizar_interface(bruto: Any) -> InterfaceSanitizada | None:
    if not isinstance(bruto, dict):
        return None
    item_id = bruto.get("id")
    nome = bruto.get("name")
    if not isinstance(item_id, str) or not item_id:
        return None
    if not isinstance(nome, str) or not nome:
        return None
    mtu_bruto = bruto.get("mtu")
    mtu = mtu_bruto if isinstance(mtu_bruto, int) else None
    mac = bruto.get("mac_address")
    tipo = bruto.get("type")
    type_label: str | None
    if isinstance(tipo, dict):
        rotulo = tipo.get("label") or tipo.get("value")
        type_label = rotulo if isinstance(rotulo, str) else None
    elif isinstance(tipo, str):
        type_label = tipo
    else:
        type_label = None
    enabled = bruto.get("enabled")
    return InterfaceSanitizada(
        id=item_id,
        name=nome,
        device_nautobot_id=_id_aninhado(bruto.get("device")),
        enabled=enabled if isinstance(enabled, bool) else None,
        mtu=mtu,
        mac_address=mac if isinstance(mac, str) and mac else None,
        type_label=type_label,
    )


def sanitizar_ip(bruto: Any) -> IpSanitizado | None:
    if not isinstance(bruto, dict):
        return None
    item_id = bruto.get("id")
    if not isinstance(item_id, str) or not item_id:
        return None
    endereco = bruto.get("address") or bruto.get("display")
    if not isinstance(endereco, str) or not endereco:
        return None
    dns = bruto.get("dns_name")
    # parent interface → device; ou assigned_object quando for device
    device_id = None
    parent = bruto.get("parent")
    if isinstance(parent, dict):
        device_id = _id_aninhado(parent.get("device"))
    if device_id is None:
        assigned = bruto.get("assigned_object")
        if isinstance(assigned, dict) and assigned.get("object_type") == "dcim.device":
            device_id = _id_aninhado(assigned)
        elif isinstance(assigned, dict):
            device_id = _id_aninhado(assigned.get("device"))
    return IpSanitizado(
        id=item_id,
        address=endereco,
        status=_status_dispositivo(bruto.get("status")),
        dns_name=dns if isinstance(dns, str) and dns else None,
        device_nautobot_id=device_id,
    )


def sanitizar_rack(bruto: Any) -> RackSanitizado | None:
    if not isinstance(bruto, dict):
        return None
    item_id = bruto.get("id")
    nome = bruto.get("name")
    if not isinstance(item_id, str) or not item_id:
        return None
    if not isinstance(nome, str) or not nome:
        return None
    return RackSanitizado(
        id=item_id,
        name=nome,
        site=_nome_aninhado(bruto.get("location")) or _nome_aninhado(bruto.get("site")),
        status=_status_dispositivo(bruto.get("status")),
    )


def sanitizar_platform(bruto: Any) -> PlatformSanitizada | None:
    if not isinstance(bruto, dict):
        return None
    item_id = bruto.get("id")
    nome = bruto.get("name")
    if not isinstance(item_id, str) or not item_id:
        return None
    if not isinstance(nome, str) or not nome:
        return None
    return PlatformSanitizada(
        id=item_id,
        name=nome,
        manufacturer=_nome_aninhado(bruto.get("manufacturer")),
    )


def _sanitizar_item(resource: RecursoInventario, bruto: Any) -> ItemSanitizado | None:
    if resource == "devices":
        return sanitizar_dispositivo(bruto)
    if resource == "interfaces":
        return sanitizar_interface(bruto)
    if resource == "ip_addresses":
        return sanitizar_ip(bruto)
    if resource == "racks":
        return sanitizar_rack(bruto)
    return sanitizar_platform(bruto)


def _classificar_resposta_inventario(status: int, corpo: Any) -> tuple[Estado, str | None]:
    if status == 401:
        return "falha_autenticacao", None
    if status == 403:
        return "autorizacao_insuficiente", None
    if status >= 500:
        return "resposta_invalida", f"o serviço respondeu com erro interno (HTTP {status})"
    if status != 200:
        return "resposta_invalida", f"resposta inesperada do serviço (HTTP {status})"
    if not isinstance(corpo, dict) or not isinstance(corpo.get("results"), list):
        return "resposta_invalida", "o endereço não respondeu no formato da API"
    return "disponivel", None


def _proximo_offset(
    offset: int,
    count: int,
    resultados: tuple[ItemSanitizado, ...],
) -> int | None:
    proximo = offset + len(resultados)
    if proximo < count and len(resultados) > 0:
        return proximo
    return None


def buscar_pagina(
    base_url: str,
    segredo: str,
    offset: int = 0,
    limit: int = LIMITE_PADRAO,
    timeout_ms: int = TIMEOUT_PADRAO_MS,
    cliente: type[httpx.Client] = httpx.Client,
    resource: RecursoInventario = "devices",
) -> ResultadoInventario:
    """GET paginado no recurso Nautobot declarado. Somente leitura."""
    inicio = time.monotonic()
    limite = min(max(limit, 1), LIMITE_MAXIMO)
    caminho = CAMINHOS.get(resource)
    if caminho is None:
        return ResultadoInventario(
            estado="resposta_invalida",
            duracao_ms=0,
            erro_sanitizado=sanitizar("resposta_invalida", "recurso_desconhecido"),
            resource=resource,
        )
    url = f"{base_url.rstrip('/')}{caminho}"
    params = {"offset": offset, "limit": limite}

    try:
        with cliente(
            timeout=timeout_ms / 1000, verify=contexto_tls_egress(), follow_redirects=False
        ) as c:
            resposta = c.get(url, headers=_cabecalho("nautobot", segredo), params=params)
    except BaseException as erro:  # noqa: BLE001 - toda falha vira estado
        estado = classificar_excecao(erro)
        duracao = int((time.monotonic() - inicio) * 1000)
        return ResultadoInventario(
            estado=estado,
            duracao_ms=duracao,
            erro_sanitizado=sanitizar(estado, None),
            resource=resource,
        )

    duracao = int((time.monotonic() - inicio) * 1000)

    corpo: Any
    try:
        corpo = resposta.json()
    except ValueError:
        corpo = None

    estado, detalhe = _classificar_resposta_inventario(resposta.status_code, corpo)
    if estado != "disponivel":
        return ResultadoInventario(
            estado=estado,
            duracao_ms=duracao,
            erro_sanitizado=sanitizar(estado, detalhe),
            resource=resource,
        )

    if not isinstance(corpo, dict):
        return ResultadoInventario(
            estado="resposta_invalida",
            duracao_ms=duracao,
            erro_sanitizado=sanitizar("resposta_invalida", "corpo_nao_objeto"),
            resource=resource,
        )

    bruto_count = corpo.get("count")
    count = (
        bruto_count
        if isinstance(bruto_count, int) and bruto_count >= 0
        else len(corpo["results"])
    )

    itens: list[ItemSanitizado] = []
    for item in corpo["results"]:
        sanitizado = _sanitizar_item(resource, item)
        if sanitizado is not None:
            itens.append(sanitizado)

    tupla = tuple(itens)
    return ResultadoInventario(
        count=count,
        results=tupla,
        next_offset=_proximo_offset(offset, count, tupla),
        duracao_ms=duracao,
        resource=resource,
    )
