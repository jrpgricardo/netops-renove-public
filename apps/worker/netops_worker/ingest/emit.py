"""Emissão de eventos do worker para a aplicação (T148, FR-019 a FR-022).

O worker **não grava na trilha**: ele não fala com PostgreSQL (ADR-0010). Ele
produz o evento, calcula o hash canônico, enfileira em disco e entrega à
aplicação por mTLS. Quem grava — e quem decide escopo, redação e retenção — é a
aplicação, do lado que tem como verificar.

O worker declara o par que acredita ser o seu, mas essa alegação **não** define
onde o evento vai parar: a aplicação deriva o escopo da identidade verificada e
manda a divergência para escopo de sistema (FR-020). O campo existe para que a
divergência seja detectável, não para ser obedecida.
"""

from __future__ import annotations

import os
import ssl
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from .canonical import VERSAO_CANONICA, payload_hash
from .queue import FilaDuravel, Ocupacao

LOTE_MAXIMO = 100


_ultimo_uuid7 = 0
_trava_uuid7 = threading.Lock()


def uuid7() -> str:
    """UUID v7: 48 bits de milissegundos + aleatório, conforme RFC 9562.

    Implementado aqui em vez de `uuid.uuid7` porque a função só existe a partir
    do Python 3.14, e a imagem do worker não está presa a essa versão. Depender
    dela faria a ordenação temporal do `event_id` — que o índice da trilha usa —
    virar detalhe de qual interpretador subiu no container.

    **Monotônico também DENTRO do milissegundo.** O v7 puro só ordena entre
    milissegundos: dois eventos no mesmo milissegundo saem em ordem aleatória, e
    um lote emitido em rajada — que é o caso normal — chegaria embaralhado. Aqui,
    quando o relógio não avançou, o valor anterior é incrementado, o que dá
    ordem estrita sem abrir mão da aleatoriedade entre milissegundos.
    """
    global _ultimo_uuid7
    with _trava_uuid7:
        ms = int(time.time() * 1000) & ((1 << 48) - 1)
        valor = (ms << 80) | int.from_bytes(os.urandom(10), "big")
        valor = (valor & ~(0xF << 76)) | (0x7 << 76)          # versão 7
        valor = (valor & ~(0b11 << 62)) | (0b10 << 62)        # variante RFC 4122
        if valor <= _ultimo_uuid7:
            # Incrementar preserva versão e variante: os bits mexidos são os
            # menos significativos do campo aleatório.
            valor = _ultimo_uuid7 + 1
        _ultimo_uuid7 = valor
    return str(uuid.UUID(int=valor))


class IngestaoRecusadaError(RuntimeError):
    """A aplicação recusou o lote. O evento CONTINUA na fila."""

    def __init__(self, status: int, codigo: str) -> None:
        super().__init__(f"ingestao_recusada:{status}:{codigo}")
        self.status = status
        self.codigo = codigo


@dataclass(frozen=True)
class ResultadoEnvio:
    aceitos: int
    duplicados: int
    ocupacao: Ocupacao


def montar_evento(
    *,
    action: str,
    outcome: str,
    correlation_id: str,
    org_id: str | None = None,
    environment_id: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    params_masked: dict[str, Any] | None = None,
    occurred_at: str | None = None,
) -> dict[str, Any]:
    """Monta o evento com id e hash próprios.

    O ``event_id`` é UUID v7 — ordenável no tempo, o que dá ao índice único da
    trilha uma chave que não fragmenta a inserção. É gerado AQUI, na origem: se
    a aplicação o gerasse, um reenvio produziria id novo e a idempotência
    desapareceria justamente no caso para o qual ela existe.
    """
    evento: dict[str, Any] = {
        "event_id": uuid7(),
        "payload_schema_version": VERSAO_CANONICA,
        "action": action,
        "outcome": outcome,
        "occurred_at": occurred_at or datetime.now(UTC).isoformat(),
        "correlation_id": correlation_id,
        "claimed_org_id": org_id,
        "claimed_environment_id": environment_id,
        "target_type": target_type,
        "target_id": target_id,
        "params_masked": params_masked or {},
    }
    evento["payload_hash"] = payload_hash(evento)
    return evento


def contexto_cliente(dir_certs: Path) -> ssl.SSLContext:
    """Contexto mTLS de CLIENTE, com verificação do servidor obrigatória.

    O worker apresenta seu certificado E confere o da aplicação. Sem a segunda
    metade, um intermediário na rede interna se passaria pela aplicação e
    coletaria a trilha inteira — mTLS de um lado só é TLS com passo extra.
    """
    ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH, cafile=str(dir_certs / "ca.crt"))
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_cert_chain(
        certfile=str(dir_certs / "worker.crt"),
        keyfile=str(dir_certs / "worker.key"),
    )
    return ctx


def enfileirar(fila: FilaDuravel, evento: dict[str, Any]) -> Ocupacao:
    """Enfileira e devolve a ocupação, para que o chamador alerte aos 80%."""
    return fila.enfileirar(evento)


def drenar(
    fila: FilaDuravel,
    *,
    base_url: str,
    dir_certs: Path,
    timeout: float = 10.0,
) -> ResultadoEnvio:
    """Envia o próximo lote e remove da fila SÓ o que a aplicação confirmou.

    A ordem — enviar, receber 202, então remover — é o que impede perda. O
    caminho inverso perderia o lote em qualquer falha entre o envio e a
    resposta, e a trilha não tem como se recuperar de um registro que nunca
    chegou.
    """
    lote = fila.espiar(LOTE_MAXIMO)
    if not lote:
        return ResultadoEnvio(0, 0, fila.ocupacao())

    with httpx.Client(verify=contexto_cliente(dir_certs), timeout=timeout) as cliente:
        resposta = cliente.post(f"{base_url}/api/internal/audit-ingest", json={"events": lote})

    if resposta.status_code != 202:
        corpo = resposta.json() if resposta.content else {}
        # Conflito de integridade (409) NÃO limpa a fila: o evento local pode ser
        # o legítimo, e apagá-lo destruiria a única cópia do lado de fora do
        # conflito. Quem decide é a investigação, não o worker.
        raise IngestaoRecusadaError(resposta.status_code, str(corpo.get("error", "desconhecido")))

    fila.confirmar([str(e["event_id"]) for e in lote])
    dados = resposta.json()
    return ResultadoEnvio(
        aceitos=int(dados.get("accepted", 0)),
        duplicados=int(dados.get("duplicates", 0)),
        ocupacao=fila.ocupacao(),
    )
