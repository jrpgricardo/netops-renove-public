"""T182 · Forma canônica e ``payload_hash`` (FR-021, ADR-0013).

**A definição é UMA SÓ e vale para os dois lados.** Este arquivo e
``apps/web/lib/audit/canonical.ts`` precisam produzir o mesmo hash para os
mesmos vetores — há teste de paridade exigindo isso. Sem ele, uma divergência de
implementação faria todo reenvio legítimo virar conflito de integridade: o modo
de falha mais barulhento e mais confuso possível, porque o sintoma acusaria
adulteração onde há apenas duas serializações do mesmo fato.

O hash decide entre **reenvio** (202) e **conflito** (409). É calculado no
momento em que o evento OCORRE, junto com o ``event_id`` — recalcular no envio
reintroduziria a divergência que ele existe para detectar.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any, Final

#: Versão da forma canônica. Muda quando a definição abaixo mudar.
VERSAO_CANONICA: Final = 1

#: Campos que entram no hash. `event_id` NÃO entra: é a chave, não o conteúdo.
CAMPOS: Final = (
    "action",
    "outcome",
    "occurred_at",
    "correlation_id",
    "target_type",
    "target_id",
    "params_masked",
)


def normalizar_data(valor: str) -> str:
    """RFC 3339 com deslocamento ``Z`` e milissegundos.

    ``...T12:00:00+00:00``, ``...T12:00:00Z`` e ``...T12:00:00.000Z`` são o
    mesmo instante escrito de três formas; compará-las cruas faria o mesmo
    evento divergir de si mesmo.
    """
    texto = valor.replace("Z", "+00:00")
    momento = datetime.fromisoformat(texto).astimezone(UTC)
    # Milissegundos, como o `toISOString()` do JavaScript produz.
    return momento.strftime("%Y-%m-%dT%H:%M:%S.") + f"{momento.microsecond // 1000:03d}Z"


def _serializar(valor: Any) -> str:
    """Chaves ordenadas em todos os níveis, sem espaço insignificante.

    Campo **ausente e campo nulo são equivalentes**: omitir e enviar ``null`` são
    o mesmo fato, e tratá-los diferente produziria conflito onde não há
    divergência.
    """
    if valor is None:
        return "null"
    if isinstance(valor, bool):
        return "true" if valor else "false"
    if isinstance(valor, (int, float)):
        return json.dumps(valor)
    if isinstance(valor, str):
        return json.dumps(valor, ensure_ascii=False)
    if isinstance(valor, (list, tuple)):
        return "[" + ",".join(_serializar(v) for v in valor) + "]"
    if isinstance(valor, dict):
        itens = sorted((k, v) for k, v in valor.items() if v is not None)
        corpo = ",".join(
            f"{json.dumps(k, ensure_ascii=False)}:{_serializar(v)}" for k, v in itens
        )
        return "{" + corpo + "}"
    raise TypeError(f"tipo não canonicalizável: {type(valor).__name__}")


def forma_canonica(evento: dict[str, Any]) -> str:
    """Monta a forma canônica do evento.

    ATENÇÃO: ``params_masked`` chega aqui **já redigido pela origem**, e o worker
    não conhece a lista de permissão por ação — ela vive na aplicação (FR-016).
    A ingestão aplica a lista DE NOVO antes de gravar, e é por isso que o worker
    precisa enviar apenas o que já passaria: enviar a mais faria o hash calculado
    aqui divergir do que a trilha guardaria.
    """
    corpo = {
        "action": evento.get("action"),
        "outcome": evento.get("outcome"),
        "occurred_at": normalizar_data(evento["occurred_at"]),
        "correlation_id": evento.get("correlation_id"),
        "target_type": evento.get("target_type"),
        "target_id": evento.get("target_id"),
        "params_masked": evento.get("params_masked") or {},
    }
    return _serializar(corpo)


def payload_hash(evento: dict[str, Any]) -> str:
    """SHA-256 da forma canônica, em hexadecimal minúsculo."""
    return hashlib.sha256(forma_canonica(evento).encode("utf-8")).hexdigest()
