"""Status de callback do controlador de lab. Sem rede e sem segredo."""

from __future__ import annotations

import importlib.util
from pathlib import Path


def _carregar():
    caminho = Path(__file__).with_name("tower_api.py")
    spec = importlib.util.spec_from_file_location("tower_api_lab", caminho)
    if spec is None or spec.loader is None:
        raise RuntimeError("tower_api indisponível")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_ida_rc_zero_e_sucesso() -> None:
    mod = _carregar()
    assert mod._status_ansible(0) == "sucesso"
    assert mod._status_ansible(2, stderr="pos_checagem ausente") == "pos_checagem_falhou"
    assert mod._status_ansible(2) == "falhou"


def test_rollback_nao_vira_sucesso() -> None:
    mod = _carregar()
    assert mod._status_ansible(0, rollback=True) == "rollback_concluido"
    assert mod._status_ansible(1, rollback=True) == "rollback_falhou"
