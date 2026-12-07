"""Sanidade do pacote: ele existe, importa e declara os módulos de risco crítico.

Não é teste de comportamento — não há comportamento ainda. É o que impede a
Subfase 1.1 de ser declarada pronta com um pacote que não carrega.
"""

import netops_worker
from netops_worker import identity, ingest


def test_pacote_importa() -> None:
    assert netops_worker.__version__ == "0.1.0"


def test_modulos_de_risco_critico_existem() -> None:
    # Os dois módulos sob piso de 90%. `preflight` não está aqui de propósito:
    # saiu do worker na revisão de isolamento de 2026-08-27 (ADR-0010).
    assert identity.__doc__
    assert ingest.__doc__
