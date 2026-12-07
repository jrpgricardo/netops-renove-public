"""Análise Batfish — mocks, sem Batfish vivo."""

from __future__ import annotations

import inspect
from typing import Any

import pytest

from netops_worker import batfish_analyze as mod
from netops_worker import server as worker_server


class _Frame:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def __len__(self) -> int:
        return len(self._rows)

    @property
    def empty(self) -> bool:
        return len(self._rows) == 0

    def to_csv(self, index: bool = False) -> str:  # noqa: FBT001,FBT002
        del index
        if not self._rows:
            return ""
        # Simula coluna Traces com status Batfish.
        return "Traces\n" + "\n".join(str(r.get("Traces", "")) for r in self._rows)


class _Answer:
    def __init__(self, frame: _Frame) -> None:
        self._frame = frame

    def frame(self) -> _Frame:
        return self._frame


class _Pergunta:
    def __init__(self, answer: _Answer) -> None:
        self._answer = answer

    def answer(self) -> _Answer:
        return self._answer


class _Q:
    def __init__(
        self,
        *,
        traceroute_frame: _Frame | None = None,
        iface_frame: _Frame | None = None,
    ) -> None:
        self._tr = traceroute_frame or _Frame([])
        self._iface = iface_frame or _Frame([])

    def traceroute(self, **_kwargs: Any) -> _Pergunta:
        return _Pergunta(_Answer(self._tr))

    def interfaceProperties(self, **_kwargs: Any) -> _Pergunta:  # noqa: N802
        # Nome camelCase espelha a API pybatfish.
        return _Pergunta(_Answer(self._iface))


class _SessaoFake:
    def __init__(self, q: _Q) -> None:
        self.q = q
        self.network: str | None = None
        self.snapshot: str | None = None

    def set_network(self, nome: str) -> str:
        self.network = nome
        return nome

    def init_snapshot(
        self,
        caminho: str,
        name: str | None = None,
        overwrite: bool = False,
    ) -> str:
        del caminho, overwrite
        self.snapshot = name or "snap"
        return self.snapshot


def test_sem_config_texts_limitacao() -> None:
    r = mod.analisar(case_kind="reachability", params={"src": "a", "dst": "b"}, config_texts={})
    assert r.outcome == "limitacao"
    assert "config_texts" in r.limitations.lower() or "ADR-0010" in r.limitations


def test_sem_params_limitacao() -> None:
    r = mod.analisar(
        case_kind="reachability",
        params={},
        config_texts={"r1": "! IOS\nhostname r1\n"},
    )
    assert r.outcome == "limitacao"
    assert "src" in r.summary.lower() or "param" in r.limitations.lower()


def test_import_pybatfish_falha_motor_ausente(monkeypatch: pytest.MonkeyPatch) -> None:
    import builtins

    real_import = builtins.__import__

    def bloqueia(name: str, *args: Any, **kwargs: Any) -> Any:
        if name == "pybatfish" or name.startswith("pybatfish."):
            raise ImportError("simulado")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", bloqueia)
    r = mod.analisar(
        case_kind="rota",
        params={"src": "a", "dst": "b"},
        config_texts={"a": "hostname a\n"},
    )
    assert r.outcome == "motor_ausente"


def test_reachability_sucesso_com_sessao_fake() -> None:
    frame = _Frame([{"Traces": "ACCEPTED: delivered to subnet"}])
    sessao = _SessaoFake(_Q(traceroute_frame=frame))

    def fabrica(_host: str) -> _SessaoFake:
        return sessao

    r = mod.analisar(
        case_kind="reachability",
        params={"src": "lab-a", "dst": "10.0.0.2"},
        config_texts={"lab-a": "hostname lab-a\n", "lab-b": "hostname lab-b\n"},
        session_factory=fabrica,
    )
    assert r.outcome == "sucesso"
    assert sessao.snapshot is not None


def test_reachability_falha_sem_caminho() -> None:
    frame = _Frame([{"Traces": "DENIED_IN: acl drop"}])
    sessao = _SessaoFake(_Q(traceroute_frame=frame))

    r = mod.analisar(
        case_kind="rota",
        params={"src": "a", "dst": "b"},
        config_texts={"a": "hostname a\n"},
        session_factory=lambda _h: sessao,
    )
    assert r.outcome == "falha"


def test_interface_presente_sucesso() -> None:
    frame = _Frame([{"Interface": "GigabitEthernet0/0", "VRF": "default"}])
    sessao = _SessaoFake(_Q(iface_frame=frame))

    r = mod.analisar(
        case_kind="interface_critica",
        params={"interface": "GigabitEthernet0/0"},
        config_texts={"r1": "hostname r1\n"},
        session_factory=lambda _h: sessao,
    )
    assert r.outcome == "sucesso"


def test_interface_ausente_falha() -> None:
    sessao = _SessaoFake(_Q(iface_frame=_Frame([])))
    r = mod.analisar(
        case_kind="interface_critica",
        params={"interface": "wan1"},
        config_texts={"r1": "hostname r1\n"},
        session_factory=lambda _h: sessao,
    )
    assert r.outcome == "falha"


def test_conexao_recusada_motor_ausente() -> None:
    def fabrica(_host: str) -> Any:
        raise ConnectionRefusedError("simulado")

    r = mod.analisar(
        case_kind="reachability",
        params={"src": "a", "dst": "b"},
        config_texts={"a": "hostname a\n"},
        session_factory=fabrica,
    )
    assert r.outcome == "motor_ausente"


def test_erro_generico_limitacao_sem_vazar_config() -> None:
    def fabrica(_host: str) -> Any:
        raise RuntimeError("segredo=super-secreto-nao-vazar")

    r = mod.analisar(
        case_kind="reachability",
        params={"src": "a", "dst": "b"},
        config_texts={"a": "password super-secreto-nao-vazar\n"},
        session_factory=fabrica,
    )
    assert r.outcome == "limitacao"
    assert "super-secreto" not in r.summary
    assert "super-secreto" not in r.limitations


def test_caso_desconhecido() -> None:
    r = mod.analisar(case_kind="bgp_hijack", config_texts={"a": "x"})
    assert r.outcome == "limitacao"


def test_batfish_host_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NETOPS_BATFISH_HOST", "  bf-lab  ")
    assert mod.batfish_host() == "bf-lab"


def test_gravar_snapshot_e_limpeza(tmp_path: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    """init_snapshot recebe dir com configs; tempfile é removido no finally."""
    visto: dict[str, str] = {}
    nomes: list[str] = []

    class Sess(_SessaoFake):
        def init_snapshot(
            self,
            caminho: str,
            name: str | None = None,
            overwrite: bool = False,
        ) -> str:
            from pathlib import Path

            visto["caminho"] = caminho
            if name:
                nomes.append(name)
            arquivos = list((Path(caminho) / "configs").glob("*.cfg"))
            visto["n"] = str(len(arquivos))
            return super().init_snapshot(caminho, name=name, overwrite=overwrite)

    sessao = Sess(_Q(traceroute_frame=_Frame([{"Traces": "ACCEPTED"}])))
    r = mod.analisar(
        case_kind="reachability",
        params={"src": "h1", "dst": "10.1.1.1"},
        config_texts={"h1": "hostname h1\n"},
        session_factory=lambda _h: sessao,
    )
    assert r.outcome == "sucesso"
    assert visto["n"] == "1"
    assert nomes and nomes[0].startswith("snap_") and len(nomes[0]) > 20
    # Diretório efêmero já não existe após retorno.
    from pathlib import Path

    assert not Path(visto["caminho"]).exists()


def test_snapshots_coordenador_unicos() -> None:
    """Duas análises no mesmo tick não compartilham o nome do snapshot."""
    nomes: list[str] = []

    class Sess(_SessaoFake):
        def init_snapshot(
            self,
            caminho: str,
            name: str | None = None,
            overwrite: bool = False,
        ) -> str:
            if name:
                nomes.append(name)
            return super().init_snapshot(caminho, name=name, overwrite=overwrite)

    for _ in range(2):
        sessao = Sess(_Q(traceroute_frame=_Frame([{"Traces": "ACCEPTED"}])))

        def _factory(_h: str, s: Sess = sessao) -> Sess:
            return s

        r = mod.analisar(
            case_kind="reachability",
            params={"src": "a", "dst": "b"},
            config_texts={"a": "hostname a\n"},
            session_factory=_factory,
        )
        assert r.outcome == "sucesso"
    assert len(nomes) == 2
    assert nomes[0] != nomes[1]


def test_abrir_sessao_usa_host(monkeypatch: pytest.MonkeyPatch) -> None:
    import sys
    import types

    criado: dict[str, Any] = {}

    class FakeSession:
        def __init__(self, **kwargs: Any) -> None:
            criado.update(kwargs)

    # Monta pacote mínimo sem depender do layout real do pybatfish instalado.
    pkg = types.ModuleType("pybatfish")
    client = types.ModuleType("pybatfish.client")
    session = types.ModuleType("pybatfish.client.session")
    session.Session = FakeSession  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "pybatfish", pkg)
    monkeypatch.setitem(sys.modules, "pybatfish.client", client)
    monkeypatch.setitem(sys.modules, "pybatfish.client.session", session)

    s = mod._abrir_sessao("meu-bf")
    assert isinstance(s, FakeSession)
    assert criado.get("host") == "meu-bf"
    assert criado.get("port_v1") == 9997
    assert criado.get("port") == 9996


def test_handler_batfish_usa_to_thread() -> None:
    src = inspect.getsource(worker_server.batfish_analyze_v3)
    assert "to_thread" in src
    assert "analisar(" in src
