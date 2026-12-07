"""T128 · Ausência de acesso ao banco no worker (FR-019).

A propriedade é uma **ausência**, e ausência não falha sozinha quando alguém a
desfaz — falha aqui. FR-019 proíbe o worker de acessar o PostgreSQL, e é essa
proibição que garante que a única forma de um evento dele chegar à trilha seja a
ingestão verificada. Havendo um segundo caminho, a verificação de identidade na
ingestão passaria a ser opcional na prática.

O teste olha três lugares, porque um driver pode entrar por qualquer um deles:
as dependências declaradas, o código importado, e o ambiente do contêiner.
"""

from __future__ import annotations

import importlib.util
import pathlib
import re

RAIZ = pathlib.Path(__file__).resolve().parents[1]

#: Drivers e ORMs de PostgreSQL. Se algum destes aparecer, FR-019 caiu.
DRIVERS_PROIBIDOS = (
    "psycopg", "psycopg2", "asyncpg", "pg8000", "sqlalchemy",
    "databases", "peewee", "tortoise", "pony", "aiopg",
)

#: Nomes de variável que carregariam conexão. Nenhum pode existir no worker.
VARIAVEIS_PROIBIDAS = ("DATABASE_URL", "POSTGRES_", "PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE")


def _codigo_do_pacote() -> str:
    """Todo o fonte do pacote, sem comentários nem docstrings.

    Comentários ficam de fora porque MENCIONAR um driver para explicar que ele
    não é usado é exatamente o que a documentação desta fronteira faz. Um teste
    que não distingue mencionar de usar proíbe documentar a garantia.
    """
    partes = []
    for arquivo in (RAIZ / "netops_worker").rglob("*.py"):
        texto = arquivo.read_text()
        texto = re.sub(r'"""[\s\S]*?"""', "", texto)
        texto = re.sub(r"'''[\s\S]*?'''", "", texto)
        texto = "\n".join(
            linha for linha in texto.split("\n") if not linha.strip().startswith("#")
        )
        partes.append(texto)
    return "\n".join(partes)


def _dependencias_declaradas() -> str:
    """Só as linhas de dependência, sem comentários.

    O `pyproject` MENCIONA os nomes proibidos em comentário, para explicar por
    que eles não estão lá. Um teste que não distingue mencionar de declarar
    proíbe documentar a garantia — e a documentação é o que impede a próxima
    pessoa de acrescentar a dependência de boa fé.
    """
    texto = (RAIZ / "pyproject.toml").read_text()
    blocos = re.findall(r"dependencies\s*=\s*\[([\s\S]*?)\]", texto)
    linhas = []
    for bloco in blocos:
        for linha in bloco.split("\n"):
            sem_comentario = linha.split("#", 1)[0].strip()
            if sem_comentario:
                linhas.append(sem_comentario)
    return "\n".join(linhas).lower()


def test_pyproject_nao_declara_driver_de_banco() -> None:
    declarado = _dependencias_declaradas()
    # A lista de dependências é o primeiro lugar onde a proibição poderia ser
    # desfeita sem ninguém notar — um `pip install` não deixa rastro em revisão.
    for driver in DRIVERS_PROIBIDOS:
        assert driver not in declarado, f"pyproject declara {driver}: FR-019 proíbe banco no worker"


def test_o_codigo_nao_importa_driver_de_banco() -> None:
    codigo = _codigo_do_pacote()
    for driver in DRIVERS_PROIBIDOS:
        assert f"import {driver}" not in codigo, f"o worker importa {driver}"
        assert f"from {driver}" not in codigo, f"o worker importa de {driver}"


def test_nenhum_driver_de_banco_esta_sequer_instalado() -> None:
    """Nem instalado no ambiente: importável é meio caminho para importado."""
    for driver in DRIVERS_PROIBIDOS:
        assert importlib.util.find_spec(driver) is None, (
            f"{driver} está instalado no ambiente do worker; "
            "hoje ninguém o importa, e amanhã alguém importa sem revisão"
        )


def test_o_codigo_nao_menciona_variavel_de_conexao() -> None:
    codigo = _codigo_do_pacote()
    for variavel in VARIAVEIS_PROIBIDAS:
        assert variavel not in codigo, f"o worker lê {variavel}"


def test_o_codigo_nao_monta_url_de_postgres() -> None:
    codigo = _codigo_do_pacote().lower()
    for esquema in ("postgres://", "postgresql://", ":5432"):
        assert esquema not in codigo, f"o worker constrói conexão de banco ({esquema})"


def test_a_ausencia_esta_documentada_no_pyproject() -> None:
    """Sem o comentário, a próxima pessoa acrescenta o driver de boa fé."""
    texto = (RAIZ / "pyproject.toml").read_text()
    assert "FR-019" in texto, "o pyproject precisa dizer POR QUE não há driver de banco"
