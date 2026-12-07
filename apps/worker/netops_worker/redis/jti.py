"""Consumo idempotente de jti via Redis (ADR-0006, T430)."""

from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass
from typing import Any, Final

PREFIXO: Final = "jti:"
TTL_SEG: Final = 120
PENDENTE: Final = "__pending__"
_POLL_MS: Final = 100
_POLL_TENTATIVAS: Final = 50


@dataclass(frozen=True)
class ResultadoJti:
    status: str
    resultado: str | None = None


def serializar_resultado_jti(resultado: dict[str, object]) -> str:
    """Formato canônico compartilhado com a camada web (T426)."""
    return json.dumps(resultado, separators=(",", ":"), sort_keys=True)


def _cliente() -> Any:
    """Cliente Redis tipado como Any: o pacote `redis` não oferece stubs estáveis."""
    import redis  # noqa: PLC0415 — opcional até REDIS_URL existir

    url = os.environ.get("REDIS_URL", "").strip()
    if not url:
        return None
    from_url: Any = redis.from_url
    return from_url(url, socket_connect_timeout=2, socket_timeout=2, decode_responses=True)


def _aguardar_resultado(cliente: Any, chave: str) -> str | None:
    for _ in range(_POLL_TENTATIVAS):
        time.sleep(_POLL_MS / 1000)
        existente = cliente.get(chave)
        if existente and existente != PENDENTE:
            return str(existente)
    return None


def consumir_jti(jti: str) -> ResultadoJti:
    cliente = _cliente()
    if cliente is None:
        raise RuntimeError("job_store_unavailable")

    chave = f"{PREFIXO}{jti}"
    try:
        existente = cliente.get(chave)
        if existente and existente != PENDENTE:
            return ResultadoJti(status="replay", resultado=existente)

        if existente == PENDENTE:
            aguardado = _aguardar_resultado(cliente, chave)
            if aguardado:
                return ResultadoJti(status="replay", resultado=aguardado)
            raise RuntimeError("job_store_unavailable")

        marcado = cliente.set(chave, PENDENTE, nx=True, ex=TTL_SEG)
        if not marcado:
            recheck = cliente.get(chave)
            if recheck and recheck != PENDENTE:
                return ResultadoJti(status="replay", resultado=recheck)
            aguardado = _aguardar_resultado(cliente, chave)
            if aguardado:
                return ResultadoJti(status="replay", resultado=aguardado)
            raise RuntimeError("job_store_unavailable")
        return ResultadoJti(status="novo")
    except RuntimeError:
        raise
    except Exception as e:
        raise RuntimeError("job_store_unavailable") from e


def gravar_resultado_jti(jti: str, resultado: dict[str, object]) -> None:
    cliente = _cliente()
    if cliente is None:
        raise RuntimeError("job_store_unavailable")
    try:
        cliente.set(f"{PREFIXO}{jti}", serializar_resultado_jti(resultado), ex=TTL_SEG)
    except Exception as e:
        raise RuntimeError("job_store_unavailable") from e
