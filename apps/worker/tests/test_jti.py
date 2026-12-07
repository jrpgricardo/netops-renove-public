"""Testes de jti Redis do worker."""

from __future__ import annotations

import json
import multiprocessing as mp
import os
import sys
import uuid
from unittest.mock import MagicMock, patch

import pytest

from netops_worker.redis.jti import (
    PENDENTE,
    consumir_jti,
    gravar_resultado_jti,
    serializar_resultado_jti,
)


def test_consumir_novo() -> None:
    mock = MagicMock()
    mock.get.return_value = None
    mock.set.return_value = True
    with patch("netops_worker.redis.jti._cliente", return_value=mock):
        r = consumir_jti("abc")
    assert r.status == "novo"


def test_replay_resultado() -> None:
    mock = MagicMock()
    mock.get.return_value = json.dumps({"verdict": "success"})
    with patch("netops_worker.redis.jti._cliente", return_value=mock):
        r = consumir_jti("abc")
    assert r.status == "replay"
    assert r.resultado is not None


def test_pendente_aguarda_resultado() -> None:
    mock = MagicMock()
    mock.get.side_effect = [PENDENTE, json.dumps({"verdict": "success"})]
    with (
        patch("netops_worker.redis.jti._cliente", return_value=mock),
        patch("netops_worker.redis.jti.time.sleep"),
    ):
        r = consumir_jti("abc")
    assert r.status == "replay"


def test_gravar_resultado() -> None:
    mock = MagicMock()
    with patch("netops_worker.redis.jti._cliente", return_value=mock):
        gravar_resultado_jti("abc", {"verdict": "success"})
    mock.set.assert_called_once()
    args = mock.set.call_args[0]
    assert args[1] == serializar_resultado_jti({"verdict": "success"})


def test_sem_redis_falha_fechada() -> None:
    with patch("netops_worker.redis.jti._cliente", return_value=None):
        with pytest.raises(RuntimeError, match="job_store_unavailable"):
            consumir_jti("abc")


def test_gravar_sem_redis() -> None:
    with patch("netops_worker.redis.jti._cliente", return_value=None):
        with pytest.raises(RuntimeError, match="job_store_unavailable"):
            gravar_resultado_jti("abc", {"verdict": "success"})


def test_corrida_set_falha_com_replay() -> None:
    mock = MagicMock()
    mock.get.side_effect = [None, json.dumps({"verdict": "timeout"})]
    mock.set.return_value = False
    with (
        patch("netops_worker.redis.jti._cliente", return_value=mock),
        patch("netops_worker.redis.jti.time.sleep"),
    ):
        r = consumir_jti("race")
    assert r.status == "replay"


def test_corrida_set_falha_sem_resultado() -> None:
    mock = MagicMock()
    mock.get.side_effect = [None, PENDENTE]
    mock.set.return_value = False
    with (
        patch("netops_worker.redis.jti._cliente", return_value=mock),
        patch("netops_worker.redis.jti._aguardar_resultado", return_value=None),
    ):
        with pytest.raises(RuntimeError, match="job_store_unavailable"):
            consumir_jti("race2")


def test_cliente_sem_url() -> None:
    from netops_worker.redis import jti as modulo

    with patch.dict("os.environ", {"REDIS_URL": ""}, clear=False):
        assert modulo._cliente() is None


def test_cliente_com_url() -> None:
    from netops_worker.redis import jti as modulo

    fake = object()
    mock_redis = MagicMock()
    mock_redis.from_url.return_value = fake
    with (
        patch.dict("os.environ", {"REDIS_URL": "redis://localhost:6379"}, clear=False),
        patch.dict(sys.modules, {"redis": mock_redis}),
    ):
        assert modulo._cliente() is fake


def _worker_replica(jti: str, url: str, fila: mp.Queue[str]) -> None:
    os.environ["REDIS_URL"] = url
    from netops_worker.redis.jti import consumir_jti, gravar_resultado_jti

    r = consumir_jti(jti)
    if r.status == "novo":
        gravar_resultado_jti(
            jti,
            {
                "verdict": "success",
                "duration_ms": 1,
                "sanitized_error": None,
                "observed_fingerprint": "fp-replica",
                "observed_fingerprint_kind": "ssh",
                "discovery": None,
            },
        )
        fila.put("executou")
    else:
        fila.put(f"replay:{r.resultado}")


@pytest.mark.integration
def test_duas_replicas_mesmo_jti_redis_real() -> None:
    """T471 · Dois processos worker distintos, mesmo jti, efeito único no Redis."""
    url = os.environ.get("REDIS_URL", "redis://127.0.0.1:6379/15")
    try:
        import redis

        cliente = redis.from_url(  # type: ignore[no-untyped-call]
            url, socket_connect_timeout=1, decode_responses=True,
        )
        cliente.ping()
    except Exception:
        pytest.skip("Redis indisponível para teste de réplicas")

    jti = f"replica-{uuid.uuid4()}"
    chave = f"jti:{jti}"
    cliente.delete(chave)

    ctx = mp.get_context("spawn")
    fila: mp.Queue[str] = ctx.Queue()
    p1 = ctx.Process(target=_worker_replica, args=(jti, url, fila))
    p2 = ctx.Process(target=_worker_replica, args=(jti, url, fila))
    p1.start()
    p2.start()
    p1.join(timeout=10)
    p2.join(timeout=10)

    eventos = [fila.get(timeout=5), fila.get(timeout=5)]
    assert sorted(eventos)[0] == "executou"
    assert sorted(eventos)[1].startswith("replay:")
    assert cliente.get(chave) is not None
    assert cliente.get(chave) != PENDENTE
    cliente.delete(chave)
