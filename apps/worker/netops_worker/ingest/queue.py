"""Fila local durável do worker (T149, FR-022, ADR-0010).

O worker não fala com PostgreSQL nem com o cofre. Quando a aplicação está fora
do ar, o evento só tem dois destinos possíveis: o disco do worker ou o
esquecimento. Esta fila é o primeiro.

**Nenhum descarte silencioso.** Ao atingir o limite, a fila FALHA FECHADA — o
chamador recebe erro e decide. Descartar o mais antigo para caber o novo seria
apagar registro de auditoria por pressão de espaço, exatamente o que um atacante
provocaria de propósito para enterrar o evento que o denuncia.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path

LIMITE_EVENTOS = 10_000
LIMITE_BYTES = 100 * 1024 * 1024  # 100 MB
LIMIAR_ALERTA = 0.80


class FilaCheiaError(RuntimeError):
    """Limite atingido. A fila recusa — e não descarta."""

    def __init__(self, motivo: str, eventos: int, bytes_usados: int) -> None:
        super().__init__(f"fila_cheia:{motivo}")
        self.motivo = motivo
        self.eventos = eventos
        self.bytes_usados = bytes_usados


@dataclass(frozen=True)
class Ocupacao:
    eventos: int
    bytes_usados: int

    @property
    def fracao(self) -> float:
        return max(
            self.eventos / LIMITE_EVENTOS,
            self.bytes_usados / LIMITE_BYTES,
        )

    @property
    def em_alerta(self) -> bool:
        return self.fracao >= LIMIAR_ALERTA


class FilaDuravel:
    """Fila persistida em SQLite, com ordem de chegada preservada.

    Durável de verdade: `synchronous=FULL`. Um evento que o worker declarou ter
    enfileirado precisa sobreviver a queda de energia — caso contrário a
    durabilidade é uma promessa que só vale quando nada dá errado, isto é,
    quando não faz falta.
    """

    def __init__(self, caminho: str | os.PathLike[str]) -> None:
        self._caminho = Path(caminho)
        self._caminho.parent.mkdir(parents=True, exist_ok=True)
        self._trava = threading.Lock()
        self._con = sqlite3.connect(self._caminho, check_same_thread=False)
        self._con.execute("pragma journal_mode=WAL")
        self._con.execute("pragma synchronous=FULL")
        self._con.execute(
            """create table if not exists fila (
                   seq integer primary key autoincrement,
                   event_id text not null unique,
                   corpo text not null,
                   tamanho integer not null)"""
        )
        self._con.commit()

    def ocupacao(self) -> Ocupacao:
        with self._trava:
            linha = self._con.execute(
                "select count(*), coalesce(sum(tamanho), 0) from fila"
            ).fetchone()
        return Ocupacao(eventos=int(linha[0]), bytes_usados=int(linha[1]))

    def enfileirar(self, evento: dict[str, object]) -> Ocupacao:
        """Acrescenta um evento. Levanta ``FilaCheiaError`` no limite."""
        corpo = json.dumps(evento, separators=(",", ":"), sort_keys=True)
        tamanho = len(corpo.encode("utf-8"))
        event_id = str(evento["event_id"])

        with self._trava:
            atual = self._con.execute(
                "select count(*), coalesce(sum(tamanho), 0) from fila"
            ).fetchone()
            eventos, usados = int(atual[0]), int(atual[1])

            if eventos + 1 > LIMITE_EVENTOS:
                raise FilaCheiaError("eventos", eventos, usados)
            if usados + tamanho > LIMITE_BYTES:
                raise FilaCheiaError("bytes", eventos, usados)

            # `or ignore`: reenfileirar o mesmo id é no-op, não duplicata. O
            # `event_id` é a chave de idempotência ponta a ponta (FR-021).
            self._con.execute(
                "insert or ignore into fila (event_id, corpo, tamanho) values (?, ?, ?)",
                (event_id, corpo, tamanho),
            )
            self._con.commit()

        return self.ocupacao()

    def espiar(self, limite: int = 100) -> list[dict[str, object]]:
        """Lê o próximo lote SEM remover — remover só depois do 202 da aplicação."""
        with self._trava:
            linhas = self._con.execute(
                "select corpo from fila order by seq limit ?", (limite,)
            ).fetchall()
        return [json.loads(linha[0]) for linha in linhas]

    def confirmar(self, event_ids: list[str]) -> int:
        """Remove os eventos que a aplicação confirmou ter recebido.

        Chamado APENAS após 202. Remover no envio perderia o evento em qualquer
        falha de rede depois do write e antes da resposta.
        """
        if not event_ids:
            return 0
        with self._trava:
            marcas = ",".join("?" * len(event_ids))
            # S608 não se aplica: `marcas` é só uma sequência de "?", e os
            # valores continuam parametrizados. Interpolar os ids seria a
            # injeção que a regra procura — e não é o que acontece aqui.
            consulta = f"delete from fila where event_id in ({marcas})"  # noqa: S608
            cur = self._con.execute(consulta, event_ids)
            self._con.commit()
            return cur.rowcount

    def fechar(self) -> None:
        with self._trava:
            self._con.close()
