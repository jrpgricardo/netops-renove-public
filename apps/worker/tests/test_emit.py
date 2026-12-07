"""T148 · Emissão de evento do worker para a aplicação (FR-019, FR-021).

O worker não grava na trilha: ele produz, enfileira e entrega. O que estes casos
protegem é a ordem — **enviar, receber 202, só então remover da fila** — porque
o caminho inverso perde o evento em qualquer falha entre o envio e a resposta, e
a trilha não se recupera de um registro que nunca chegou.
"""

from __future__ import annotations

import ssl
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from netops_worker.ingest import emit
from netops_worker.ingest.canonical import VERSAO_CANONICA, payload_hash
from netops_worker.ingest.queue import FilaDuravel


@pytest.fixture()
def fila(tmp_path: Path) -> Iterator[FilaDuravel]:
    f = FilaDuravel(tmp_path / "fila.db")
    yield f
    f.fechar()


class ClienteFalso:
    """Dublê aderente ao contrato de `httpx.Client` usado por `drenar`."""

    def __init__(self, resposta: httpx.Response, registro: dict[str, Any]) -> None:
        self._resposta = resposta
        self._registro = registro

    def __enter__(self) -> ClienteFalso:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def post(self, url: str, json: dict[str, Any]) -> httpx.Response:
        self._registro["url"] = url
        self._registro["corpo"] = json
        return self._resposta


def instalar(
    monkeypatch: pytest.MonkeyPatch, status: int, corpo: dict[str, Any]
) -> dict[str, Any]:
    registro: dict[str, Any] = {}
    resposta = httpx.Response(status, json=corpo, request=httpx.Request("POST", "https://web:3443/x"))
    monkeypatch.setattr(emit, "contexto_cliente", lambda _dir: None)
    # Em `httpx`, e não em `emit.httpx`: é o mesmo objeto de módulo, e o `emit`
    # não reexporta o nome — alcançá-lo por lá seria depender de um detalhe de
    # importação que qualquer arrumação de imports quebraria.
    monkeypatch.setattr(httpx, "Client", lambda **_kw: ClienteFalso(resposta, registro))
    return registro


def test_uuid7_tem_versao_e_variante_corretas() -> None:
    import uuid

    u = uuid.UUID(emit.uuid7())
    assert u.version == 7
    assert (u.int >> 62) & 0b11 == 0b10


def test_uuid7_e_ordenavel_no_tempo() -> None:
    # A ordenação temporal é o que impede o índice único da trilha de fragmentar.
    anteriores = [emit.uuid7() for _ in range(50)]
    assert anteriores == sorted(anteriores)


def test_montar_evento_calcula_o_hash_da_forma_canonica() -> None:
    e = emit.montar_evento(
        action="worker.identity_rejected", outcome="negado", correlation_id="c-1"
    )
    assert e["payload_schema_version"] == VERSAO_CANONICA
    assert e["payload_hash"] == payload_hash(e)
    assert len(e["payload_hash"]) == 64


def test_event_id_e_unico_por_evento() -> None:
    a = emit.montar_evento(action="a", outcome="negado", correlation_id="c")
    b = emit.montar_evento(action="a", outcome="negado", correlation_id="c")
    assert a["event_id"] != b["event_id"]


def test_escopo_e_apenas_alegado() -> None:
    e = emit.montar_evento(
        action="a", outcome="negado", correlation_id="c", org_id="org-1", environment_id="env-1"
    )
    # O nome dos campos é parte da garantia: o worker ALEGA, a aplicação decide.
    assert e["claimed_org_id"] == "org-1"
    assert "org_id" not in e


def test_enfileirar_devolve_ocupacao(fila: FilaDuravel) -> None:
    e = emit.montar_evento(action="a", outcome="negado", correlation_id="c")
    assert emit.enfileirar(fila, e).eventos == 1


def test_drenar_com_fila_vazia_nao_faz_requisicao(
    fila: FilaDuravel, monkeypatch: pytest.MonkeyPatch
) -> None:
    registro = instalar(monkeypatch, 202, {"accepted": 0, "duplicates": 0})
    r = emit.drenar(fila, base_url="https://web:3443", dir_certs=Path("/x"))
    assert r.aceitos == 0
    assert registro == {}


def test_drenar_remove_da_fila_somente_apos_202(
    fila: FilaDuravel, monkeypatch: pytest.MonkeyPatch
) -> None:
    e = emit.montar_evento(action="a", outcome="negado", correlation_id="c")
    emit.enfileirar(fila, e)
    registro = instalar(monkeypatch, 202, {"accepted": 1, "duplicates": 0})

    r = emit.drenar(fila, base_url="https://web:3443", dir_certs=Path("/x"))
    assert r.aceitos == 1
    assert fila.ocupacao().eventos == 0
    assert registro["url"] == "https://web:3443/api/internal/audit-ingest"
    assert registro["corpo"]["events"][0]["event_id"] == e["event_id"]


def test_recusa_mantem_o_evento_na_fila(
    fila: FilaDuravel, monkeypatch: pytest.MonkeyPatch
) -> None:
    emit.enfileirar(fila, emit.montar_evento(action="a", outcome="negado", correlation_id="c"))
    instalar(monkeypatch, 401, {"error": "identidade_recusada"})

    with pytest.raises(emit.IngestaoRecusadaError) as exc:
        emit.drenar(fila, base_url="https://web:3443", dir_certs=Path("/x"))
    assert exc.value.status == 401
    assert exc.value.codigo == "identidade_recusada"
    # Nada foi confirmado, então nada sai da fila.
    assert fila.ocupacao().eventos == 1


def test_conflito_409_nao_limpa_a_fila(
    fila: FilaDuravel, monkeypatch: pytest.MonkeyPatch
) -> None:
    emit.enfileirar(fila, emit.montar_evento(action="a", outcome="negado", correlation_id="c"))
    instalar(monkeypatch, 409, {"error": "conflito_integridade"})

    with pytest.raises(emit.IngestaoRecusadaError):
        emit.drenar(fila, base_url="https://web:3443", dir_certs=Path("/x"))
    # Apagar aqui destruiria a única cópia do lado de fora do conflito, e quem
    # decide o que fazer com ela é a investigação — não o worker.
    assert fila.ocupacao().eventos == 1


def test_drenar_respeita_o_lote_maximo(
    fila: FilaDuravel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(emit, "LOTE_MAXIMO", 3)
    for _ in range(5):
        emit.enfileirar(fila, emit.montar_evento(action="a", outcome="negado", correlation_id="c"))
    registro = instalar(monkeypatch, 202, {"accepted": 3, "duplicates": 0})

    emit.drenar(fila, base_url="https://web:3443", dir_certs=Path("/x"))
    assert len(registro["corpo"]["events"]) == 3
    assert fila.ocupacao().eventos == 2


def test_contexto_cliente_verifica_o_servidor(pki: dict[str, Any]) -> None:
    """mTLS de um lado só é TLS com passo extra.

    Reaproveita a PKI efêmera do `conftest` — o mesmo material que o servidor do
    worker usa. Emitir outra por fora exigiria chamar `openssl` por subprocesso,
    e um teste que dispara processo externo prova o `openssl` junto com o que
    pretendia provar.
    """
    ctx = emit.contexto_cliente(Path(pki["ca"]).parent)

    assert ctx.verify_mode == ssl.CERT_REQUIRED
    # `check_hostname` é a metade que falta no mTLS de um lado só: sem ela, um
    # intermediário na rede interna se passa pela aplicação e colhe a trilha.
    assert ctx.check_hostname is True
    assert ctx.minimum_version == ssl.TLSVersion.TLSv1_3


def test_emit_nao_importa_driver_de_banco_nem_cliente_de_cofre() -> None:
    fonte = Path(emit.__file__).read_text(encoding="utf-8")
    codigo = "\n".join(
        linha for linha in fonte.splitlines() if not linha.strip().startswith("#")
    )
    for proibido in ("psycopg", "asyncpg", "hvac", "openbao", "postgres://"):
        assert proibido not in codigo, f"o worker não pode alcançar {proibido}"
