"""T933/T934 · Fronteira do worker na execução governada (ADR-0030).

O worker permanece coleta/validação de leitura. Não pode importar cliente AWX,
tabelas automation_*, nem montar URL de AWX. A ausência é o gate: se alguém
acrescentar o atalho, esta suíte falha.
"""

from __future__ import annotations

import pathlib
import re

RAIZ = pathlib.Path(__file__).resolve().parents[1]

#: Superfícies de automação/escrita governada — proibidas no worker.
IMPORTS_PROIBIDOS = (
    "awx",
    "ansible_runner",
    "towerlib",
    "automation_plan",
    "automation_execution",
    "automation_playbook",
)

VARIAVEIS_PROIBIDAS = (
    "AWX_BASE_URL",
    "AWX_TOKEN",
    "AWX_HOST",
    "TOWER_HOST",
    "TOWER_USERNAME",
    "TOWER_PASSWORD",
)

CAMINHOS_PROIBIDOS = (
    "/api/v2/job_templates",
    "automation_execution",
    "automation_playbook",
    "credential_injection",
)


def _codigo_do_pacote() -> str:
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
    texto = (RAIZ / "pyproject.toml").read_text()
    blocos = re.findall(r"dependencies\s*=\s*\[([\s\S]*?)\]", texto)
    linhas = []
    for bloco in blocos:
        for linha in bloco.split("\n"):
            sem = linha.split("#", 1)[0].strip()
            if sem:
                linhas.append(sem)
    return "\n".join(linhas).lower()


def test_pyproject_nao_declara_cliente_awx() -> None:
    declarado = _dependencias_declaradas()
    for nome in ("awxkit", "ansible-runner", "towerlib"):
        assert nome not in declarado, f"pyproject declara {nome}: ADR-0030"


def test_codigo_nao_importa_superficie_de_automacao() -> None:
    codigo = _codigo_do_pacote()
    for nome in IMPORTS_PROIBIDOS:
        assert f"import {nome}" not in codigo, f"worker importa {nome}"
        assert f"from {nome}" not in codigo, f"worker importa de {nome}"


def test_codigo_nao_le_variaveis_awx() -> None:
    codigo = _codigo_do_pacote()
    for var in VARIAVEIS_PROIBIDAS:
        assert var not in codigo, f"worker lê {var}"


def test_codigo_nao_monta_caminho_awx_nem_tabela_automation() -> None:
    codigo = _codigo_do_pacote().lower()
    for caminho in CAMINHOS_PROIBIDOS:
        assert caminho.lower() not in codigo, f"worker menciona {caminho}"


def test_ausencia_documentada_no_pyproject() -> None:
    texto = (RAIZ / "pyproject.toml").read_text()
    assert "ADR-0010" in texto or "ADR-0030" in texto or "AWX" in texto, (
        "pyproject precisa documentar a fronteira (sem AWX / automation_* no worker)"
    )
