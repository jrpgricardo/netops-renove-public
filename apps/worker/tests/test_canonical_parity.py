"""T186 · Paridade da forma canônica: o lado Python (ADR-0013).

Confere a implementação do worker contra o MESMO contrato de vetores que o teste
TypeScript usa. Se os dois lados divergirem, a aplicação recusa como adulterado
um evento íntegro — e a recusa é permanente, porque a trilha não aceita correção.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from netops_worker.ingest.canonical import VERSAO_CANONICA, forma_canonica, payload_hash

# A imagem do worker copia APENAS `apps/worker`, então o contrato em `specs/`
# não existe lá dentro. A cópia abaixo viaja junto dos testes, e um teste de
# contrato do lado da aplicação (`worker-contracts.spec.ts`) exige que as duas
# sejam byte a byte idênticas — a duplicação existe, mas não pode divergir em
# silêncio, que é o único jeito de ela machucar.
VETORES = Path(__file__).resolve().parent / "vectors/canonical-vectors.json"


def carregar() -> dict[str, Any]:
    # Ausência é FALHA, nunca pulo: um teste de paridade que se omite em
    # silêncio deixa passar exatamente a divergência que ele existe para pegar.
    assert VETORES.exists(), f"vetores de paridade ausentes: {VETORES}"
    dados: dict[str, Any] = json.loads(VETORES.read_text(encoding="utf-8"))
    return dados


def test_versao_canonica_coincide() -> None:
    assert carregar()["versao_canonica"] == VERSAO_CANONICA


@pytest.mark.parametrize("vetor", carregar()["vetores"], ids=lambda v: v["nome"])
def test_hash_identico_ao_lado_typescript(vetor: dict[str, Any]) -> None:
    assert payload_hash(vetor["evento"]) == vetor["payload_hash"]


@pytest.mark.parametrize("vetor", carregar()["vetores"], ids=lambda v: v["nome"])
def test_forma_canonica_identica_byte_a_byte(vetor: dict[str, Any]) -> None:
    # Comparar a FORMA, e não só o hash: dois hashes iguais por acaso são
    # improváveis, mas uma forma divergente denuncia o problema antes de ele
    # virar recusa em produção.
    assert forma_canonica(vetor["evento"]) == vetor["forma_canonica"]


def test_ordem_das_chaves_nao_altera_o_hash() -> None:
    a = {
        "action": "worker.identity_rejected",
        "outcome": "negado",
        "occurred_at": "2026-08-29T10:00:00.000Z",
        "correlation_id": "c-1",
    }
    b = {k: a[k] for k in reversed(list(a))}
    assert payload_hash(a) == payload_hash(b)


def test_data_invalida_e_recusada() -> None:
    with pytest.raises(ValueError):
        forma_canonica(
            {
                "action": "worker.identity_rejected",
                "outcome": "negado",
                "occurred_at": "ontem",
                "correlation_id": "c-1",
            }
        )


def test_tipos_primitivos_na_forma_canonica() -> None:
    """Booleano, número e lista precisam serializar como do lado TypeScript.

    Um tipo que serializa diferente produz hash diferente para o mesmo evento —
    e a aplicação chama de adulteração o que é só divergência de serialização.
    """
    from netops_worker.ingest.canonical import _serializar

    assert _serializar(True) == "true"
    assert _serializar(False) == "false"
    assert _serializar(None) == "null"
    assert _serializar(3) == "3"
    assert _serializar(1.5) == "1.5"
    assert _serializar([1, "a", None]) == '[1,"a",null]'
    assert _serializar({"b": 1, "a": 2}) == '{"a":2,"b":1}'
    # Nulo dentro de objeto some — ausente e nulo são o mesmo fato.
    assert _serializar({"a": 1, "b": None}) == '{"a":1}'
    # Acento sai literal, não escapado: `ensure_ascii=False` nos dois lados.
    assert _serializar("ção") == '"ção"'


def test_tipo_nao_canonicalizavel_e_recusado() -> None:
    from netops_worker.ingest.canonical import _serializar

    with pytest.raises(TypeError):
        _serializar(object())
