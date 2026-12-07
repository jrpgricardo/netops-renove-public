"""T144 · Fila local durável do worker (FR-022, ADR-0010).

O que se prova: a fila **falha fechada** no limite e **nunca descarta**.
Descartar o mais antigo para caber o novo seria apagar registro de auditoria por
pressão de espaço — exatamente o que um atacante provocaria de propósito para
enterrar o evento que o denuncia.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest

from netops_worker.ingest import queue as q


def evento(n: int, tamanho_extra: int = 0) -> dict[str, object]:
    return {
        "event_id": f"00000000-0000-7000-8000-{n:012d}",
        "action": "worker.identity_rejected",
        "outcome": "negado",
        "enchimento": "x" * tamanho_extra,
    }


@pytest.fixture()
def fila(tmp_path: Path) -> Iterator[q.FilaDuravel]:
    f = q.FilaDuravel(tmp_path / "fila.db")
    yield f
    f.fechar()


def test_ordem_de_chegada_preservada(fila: q.FilaDuravel) -> None:
    for i in range(5):
        fila.enfileirar(evento(i))
    lidos = [e["event_id"] for e in fila.espiar(10)]
    assert lidos == [evento(i)["event_id"] for i in range(5)]


def test_sobrevive_a_reabertura(tmp_path: Path) -> None:
    caminho = tmp_path / "fila.db"
    f1 = q.FilaDuravel(caminho)
    f1.enfileirar(evento(1))
    f1.fechar()

    # Durabilidade que só vale enquanto o processo vive não é durabilidade.
    f2 = q.FilaDuravel(caminho)
    assert f2.ocupacao().eventos == 1
    assert f2.espiar()[0]["event_id"] == evento(1)["event_id"]
    f2.fechar()


def test_espiar_nao_remove(fila: q.FilaDuravel) -> None:
    fila.enfileirar(evento(1))
    fila.espiar()
    # Remover no envio perderia o evento em qualquer falha antes da resposta.
    assert fila.ocupacao().eventos == 1


def test_confirmar_remove_apenas_o_confirmado(fila: q.FilaDuravel) -> None:
    for i in range(3):
        fila.enfileirar(evento(i))
    removidos = fila.confirmar([str(evento(0)["event_id"]), str(evento(2)["event_id"])])
    assert removidos == 2
    assert [e["event_id"] for e in fila.espiar()] == [evento(1)["event_id"]]


def test_reenfileirar_mesmo_id_nao_duplica(fila: q.FilaDuravel) -> None:
    fila.enfileirar(evento(1))
    fila.enfileirar(evento(1))
    assert fila.ocupacao().eventos == 1


def test_alerta_aos_80_por_cento(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(q, "LIMITE_EVENTOS", 10)
    f = q.FilaDuravel(tmp_path / "fila.db")
    try:
        for i in range(7):
            ocupacao = f.enfileirar(evento(i))
        assert ocupacao.em_alerta is False
        ocupacao = f.enfileirar(evento(7))
        assert ocupacao.fracao == pytest.approx(0.8)
        assert ocupacao.em_alerta is True
    finally:
        f.fechar()


def test_falha_fechada_no_limite_de_eventos(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(q, "LIMITE_EVENTOS", 3)
    f = q.FilaDuravel(tmp_path / "fila.db")
    try:
        for i in range(3):
            f.enfileirar(evento(i))
        with pytest.raises(q.FilaCheiaError) as exc:
            f.enfileirar(evento(99))
        assert exc.value.motivo == "eventos"
        # NENHUM descarte: os três originais continuam lá.
        assert f.ocupacao().eventos == 3
        assert [e["event_id"] for e in f.espiar()] == [evento(i)["event_id"] for i in range(3)]
    finally:
        f.fechar()


def test_falha_fechada_no_limite_de_bytes(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(q, "LIMITE_BYTES", 2_000)
    f = q.FilaDuravel(tmp_path / "fila.db")
    try:
        f.enfileirar(evento(1, tamanho_extra=1_500))
        with pytest.raises(q.FilaCheiaError) as exc:
            f.enfileirar(evento(2, tamanho_extra=1_500))
        assert exc.value.motivo == "bytes"
        assert f.ocupacao().eventos == 1
    finally:
        f.fechar()


def test_limites_declarados_conforme_o_requisito() -> None:
    assert q.LIMITE_EVENTOS == 10_000
    assert q.LIMITE_BYTES == 100 * 1024 * 1024
    assert q.LIMIAR_ALERTA == 0.80


def test_nenhum_caminho_de_descarte_no_codigo() -> None:
    fonte = Path(q.__file__).read_text(encoding="utf-8")
    # Sem comentários: mencionar "descarte" ao explicar por que ele NÃO existe
    # não pode reprovar o teste.
    codigo = "\n".join(
        linha for linha in fonte.splitlines() if not linha.strip().startswith("#")
    )
    for proibido in ("delete from fila where seq", "order by seq limit 1)", "pop("):
        assert proibido not in codigo, f"caminho de descarte silencioso: {proibido}"
