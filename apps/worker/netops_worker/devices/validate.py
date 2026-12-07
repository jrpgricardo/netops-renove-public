"""Orquestração de validação multivendor (T436)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from netops_worker.devices.cml import validar as validar_cml
from netops_worker.devices.fortios import validar as validar_fortios
from netops_worker.devices.iosxe import validar as validar_iosxe
from netops_worker.devices.junos import validar as validar_junos
from netops_worker.devices.routeros import validar as validar_routeros
from netops_worker.devices.sanitize import mensagem_padrao


@dataclass(frozen=True)
class PedidoValidacao:
    device_id: str
    platform_id: str
    address: str
    port: int
    auth_method: str
    secret: dict[str, str]
    fixed_addresses: list[str]
    known_host_fingerprint: str | None
    include_discovery: bool
    timeout_ms: int


@dataclass(frozen=True)
class RespostaValidacao:
    verdict: str
    duration_ms: int
    sanitized_error: str | None
    observed_fingerprint: str | None
    observed_fingerprint_kind: str | None
    discovery: dict[str, Any] | None


def executar(pedido: PedidoValidacao) -> RespostaValidacao:
    if pedido.fixed_addresses and pedido.address not in pedido.fixed_addresses:
        import ipaddress

        try:
            host_ip = ipaddress.ip_address(pedido.address)
            permitido = any(
                ipaddress.ip_address(a) == host_ip for a in pedido.fixed_addresses
            )
        except ValueError:
            permitido = pedido.address in pedido.fixed_addresses
        if not permitido:
            return RespostaValidacao(
                verdict="target_out_of_range",
                duration_ms=0,
                sanitized_error="endereço efetivo fora da faixa fixada",
                observed_fingerprint=None,
                observed_fingerprint_kind=None,
                discovery=None,
            )

    if pedido.platform_id == "ios-xe":
        ri = validar_iosxe(
            pedido.address,
            pedido.port,
            pedido.auth_method,
            pedido.secret,
            pedido.known_host_fingerprint,
            pedido.timeout_ms,
            pedido.include_discovery,
        )
        verdict, duration_ms = ri.verdict, ri.duration_ms
        sanitized_error = ri.sanitized_error
        observed_fingerprint = ri.observed_fingerprint
        observed_fingerprint_kind = ri.observed_fingerprint_kind
        discovery = ri.discovery
    elif pedido.platform_id == "fortios":
        rf = validar_fortios(
            pedido.address,
            pedido.port,
            pedido.auth_method,
            pedido.secret,
            pedido.known_host_fingerprint,
            pedido.timeout_ms,
            pedido.include_discovery,
        )
        verdict, duration_ms = rf.verdict, rf.duration_ms
        sanitized_error = rf.sanitized_error
        observed_fingerprint = rf.observed_fingerprint
        observed_fingerprint_kind = rf.observed_fingerprint_kind
        discovery = rf.discovery
    elif pedido.platform_id == "junos":
        rj = validar_junos(
            pedido.address,
            pedido.port,
            pedido.auth_method,
            pedido.secret,
            pedido.known_host_fingerprint,
            pedido.timeout_ms,
            pedido.include_discovery,
        )
        verdict, duration_ms = rj.verdict, rj.duration_ms
        sanitized_error = rj.sanitized_error
        observed_fingerprint = rj.observed_fingerprint
        observed_fingerprint_kind = rj.observed_fingerprint_kind
        discovery = rj.discovery
    elif pedido.platform_id == "routeros":
        rr = validar_routeros(
            pedido.address,
            pedido.port,
            pedido.auth_method,
            pedido.secret,
            pedido.known_host_fingerprint,
            pedido.timeout_ms,
            pedido.include_discovery,
        )
        verdict, duration_ms = rr.verdict, rr.duration_ms
        sanitized_error = rr.sanitized_error
        observed_fingerprint = rr.observed_fingerprint
        observed_fingerprint_kind = rr.observed_fingerprint_kind
        discovery = rr.discovery
    elif pedido.platform_id == "cml":
        rc = validar_cml(
            pedido.address,
            pedido.port,
            pedido.auth_method,
            pedido.secret,
            pedido.known_host_fingerprint,
            pedido.timeout_ms,
            pedido.include_discovery,
        )
        verdict, duration_ms = rc.verdict, rc.duration_ms
        sanitized_error = rc.sanitized_error
        observed_fingerprint = rc.observed_fingerprint
        observed_fingerprint_kind = rc.observed_fingerprint_kind
        discovery = rc.discovery
    else:
        return RespostaValidacao(
            verdict="method_incompatible",
            duration_ms=0,
            sanitized_error=f"plataforma {pedido.platform_id} não implementada nesta fase",
            observed_fingerprint=None,
            observed_fingerprint_kind=None,
            discovery=None,
        )

    erro = sanitized_error
    if erro is None and verdict != "success":
        erro = mensagem_padrao(verdict)

    return RespostaValidacao(
        verdict=verdict,
        duration_ms=duration_ms,
        sanitized_error=erro,
        observed_fingerprint=observed_fingerprint,
        observed_fingerprint_kind=observed_fingerprint_kind,
        discovery=discovery,
    )
