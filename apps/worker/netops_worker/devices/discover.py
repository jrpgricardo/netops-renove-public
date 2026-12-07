"""Coleta somente-leitura pós-validação (T440, FR-019)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from netops_worker.devices.sanitize import mensagem_padrao
from netops_worker.devices.validate import PedidoValidacao
from netops_worker.devices.validate import executar as executar_validacao


@dataclass(frozen=True)
class PedidoDescoberta:
    device_id: str
    platform_id: str
    address: str
    port: int
    auth_method: str
    secret: dict[str, str]
    fixed_addresses: list[str]
    known_host_fingerprint: str | None
    timeout_ms: int


@dataclass(frozen=True)
class RespostaDescoberta:
    discovery: dict[str, Any]
    duration_ms: int


class DescobertaIndisponivelError(Exception):
    def __init__(self, verdict: str, sanitized_error: str) -> None:
        self.verdict = verdict
        self.sanitized_error = sanitized_error
        super().__init__(sanitized_error)


def executar(pedido: PedidoDescoberta) -> RespostaDescoberta:
    """Reconecta com os mesmos guardas e retorna inventário normalizado."""
    resultado = executar_validacao(
        PedidoValidacao(
            device_id=pedido.device_id,
            platform_id=pedido.platform_id,
            address=pedido.address,
            port=pedido.port,
            auth_method=pedido.auth_method,
            secret=pedido.secret,
            fixed_addresses=pedido.fixed_addresses,
            known_host_fingerprint=pedido.known_host_fingerprint,
            include_discovery=True,
            timeout_ms=pedido.timeout_ms,
        ),
    )
    if resultado.verdict != "success":
        raise DescobertaIndisponivelError(
            resultado.verdict,
            resultado.sanitized_error or mensagem_padrao(resultado.verdict),
        )
    desc = resultado.discovery or {"partial": True}
    return RespostaDescoberta(discovery=desc, duration_ms=resultado.duration_ms)
