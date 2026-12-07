"""Adaptador HTTP somente-leitura — CML Product API (controller).

Não confundir com nó IOS-XE dentro de uma topologia CML: este cliente fala
apenas com o **controller** (`/api/v0/…`), nunca com CLI/SSH de simulador.

Contrato F1: **apenas GET**. Não há create/start/stop/edit de lab ou node.
"""

from __future__ import annotations

from typing import Final

import httpx

SYSTEM_INFORMATION: Final = "/api/v0/system_information"
LABS: Final = "/api/v0/labs"

# Superfície pública do módulo — mutação proibida nesta fase.
__all__ = (
    "SYSTEM_INFORMATION",
    "LABS",
    "base_url",
    "get_system_information",
    "get_labs",
    "abrir_cliente",
)


def base_url(host: str, port: int) -> str:
    return f"https://{host}:{port}"


def get_system_information(
    host: str,
    port: int,
    timeout_s: float,
    *,
    client: httpx.Client,
) -> httpx.Response:
    """Metadados públicos do controller (sem credencial)."""
    _ = timeout_s  # timeout vem do client
    return client.get(f"{base_url(host, port)}{SYSTEM_INFORMATION}")


def get_labs(
    host: str,
    port: int,
    jwt: str,
    timeout_s: float,
    *,
    client: httpx.Client,
) -> httpx.Response:
    """Lista labs — exige JWT RO; não inicia/para nós."""
    _ = timeout_s  # timeout vem do client
    return client.get(
        f"{base_url(host, port)}{LABS}",
        headers={"Authorization": f"Bearer {jwt}"},
    )


def abrir_cliente(timeout_s: float) -> httpx.Client:
    """Cliente egress lab — verificação TLS relaxada; pin via fingerprint no validador."""
    return httpx.Client(verify=False, timeout=timeout_s)  # noqa: S501
