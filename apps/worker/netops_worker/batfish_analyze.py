"""Análise Batfish no worker (pybatfish) — sem Postgres/OpenBao (ADR-0010).

Configs chegam no corpo da requisição; snapshot efêmero em tempfile.
"""

from __future__ import annotations

import os
import re
import shutil
import tempfile
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

CASOS = frozenset({"reachability", "rota", "interface_critica"})


@dataclass(frozen=True)
class ResultadoAnalise:
    outcome: str
    limitations: str
    summary: str


def batfish_host() -> str:
    return (os.environ.get("NETOPS_BATFISH_HOST") or "batfish").strip() or "batfish"


def _abrir_sessao(host: str) -> Any:
    from pybatfish.client.session import Session

    return Session(host=host, port_v1=9997, port=9996)


def _gravar_configs(base: Path, config_texts: dict[str, str]) -> None:
    configs = base / "configs"
    configs.mkdir(parents=True, exist_ok=True)
    for nome, texto in config_texts.items():
        seguro = re.sub(r"[^\w.\-]+", "_", nome.strip())[:120] or "device"
        (configs / f"{seguro}.cfg").write_text(texto, encoding="utf-8")


def _sanitizar(msg: str) -> str:
    limpo = re.sub(r"(?i)(password|secret|token|key)\s*=\s*\S+", r"\1=***", msg)
    limpo = re.sub(r"(?i)super-secreto\S*", "***", limpo)
    return limpo[:500]


def analisar(
    *,
    case_kind: str,
    params: dict[str, str] | None = None,
    config_texts: dict[str, str] | None = None,
    host: str | None = None,
    session_factory: Callable[[str], Any] | None = None,
) -> ResultadoAnalise:
    params = params or {}
    configs = {
        k.strip(): v
        for k, v in (config_texts or {}).items()
        if isinstance(k, str) and isinstance(v, str) and k.strip() and v.strip()
    }
    if not configs:
        return ResultadoAnalise(
            outcome="limitacao",
            limitations=(
                "Sem config_texts no pedido — o worker não lê banco (ADR-0010). "
                "Envie hostname→config no corpo."
            ),
            summary="Análise Batfish sem configs efêmeras.",
        )

    if case_kind not in CASOS:
        return ResultadoAnalise(
            outcome="limitacao",
            limitations=(
                f"Caso '{case_kind}' não suportado "
                f"(aceitos: {', '.join(sorted(CASOS))})."
            ),
            summary=f"Caso {case_kind} desconhecido.",
        )

    if case_kind in {"reachability", "rota"}:
        src = (params.get("src") or "").strip()
        dst = (params.get("dst") or "").strip()
        if not src or not dst:
            return ResultadoAnalise(
                outcome="limitacao",
                limitations="Parâmetros src/dst obrigatórios para reachability/rota.",
                summary="Caso sem src/dst — sem veredito.",
            )
    else:
        iface = (params.get("interface") or "").strip()
        if not iface:
            return ResultadoAnalise(
                outcome="limitacao",
                limitations="Parâmetro interface obrigatório para interface_critica.",
                summary="Caso interface_critica sem interface.",
            )

    alvo = (host or batfish_host()).strip()
    fabrica = session_factory or _abrir_sessao
    tmp: str | None = None
    try:
        try:
            sessao = fabrica(alvo)
        except ImportError:
            return ResultadoAnalise(
                outcome="motor_ausente",
                limitations="pybatfish não instalado neste worker.",
                summary=f"Caso {case_kind}: motor ausente (import).",
            )
        except (ConnectionError, OSError, TimeoutError):
            return ResultadoAnalise(
                outcome="motor_ausente",
                limitations=f"Batfish inacessível em {alvo}.",
                summary=f"Caso {case_kind}: conexão recusada/indisponível.",
            )
        except Exception as exc:  # noqa: BLE001
            return ResultadoAnalise(
                outcome="limitacao",
                limitations=(
                    f"Falha ao abrir sessão Batfish: {_sanitizar(type(exc).__name__)}."
                ),
                summary=f"Caso {case_kind}: sessão não iniciada.",
            )

        tmp = tempfile.mkdtemp(prefix="netops-bf-")
        base = Path(tmp)
        _gravar_configs(base, configs)
        # UUID por análise — evita colisão entre threads no mesmo tick de clock.
        snap_name = f"snap_{uuid.uuid4().hex}"
        try:
            sessao.set_network("netops_lab")
            sessao.init_snapshot(str(base), name=snap_name, overwrite=True)
        except Exception as exc:  # noqa: BLE001
            return ResultadoAnalise(
                outcome="limitacao",
                limitations=(
                    f"Falha ao carregar snapshot: {_sanitizar(type(exc).__name__)}."
                ),
                summary=f"Caso {case_kind}: snapshot não carregado.",
            )

        try:
            if case_kind in {"reachability", "rota"}:
                src = (params.get("src") or "").strip()
                dst = (params.get("dst") or "").strip()
                try:
                    ans = sessao.q.traceroute(
                        startLocation=src, headers={"dstIps": dst}
                    ).answer()
                    frame = ans.frame()
                    csv = (
                        frame.to_csv(index=False)
                        if hasattr(frame, "to_csv")
                        else str(frame)
                    )
                    ok = "ACCEPTED" in csv.upper()
                    if "DENIED" in csv.upper() or len(frame) == 0:
                        ok = False
                    return ResultadoAnalise(
                        outcome="sucesso" if ok else "falha",
                        limitations=(
                            "Análise pybatfish (traceroute) sobre snapshot efêmero."
                        ),
                        summary=(
                            f"{case_kind}: caminho {src} → {dst} "
                            + ("encontrado." if ok else "não encontrado ou negado.")
                        ),
                    )
                except Exception as exc:  # noqa: BLE001
                    return ResultadoAnalise(
                        outcome="limitacao",
                        limitations=(
                            f"Consulta traceroute falhou: "
                            f"{_sanitizar(type(exc).__name__)}."
                        ),
                        summary=f"{case_kind}: sem veredito de rota.",
                    )

            iface = (params.get("interface") or "").strip()
            try:
                ans = sessao.q.interfaceProperties(interfaces=iface).answer()
                frame = ans.frame()
                presente = len(frame) > 0
                return ResultadoAnalise(
                    outcome="sucesso" if presente else "falha",
                    limitations=(
                        "Análise pybatfish (interfaceProperties) "
                        "sobre snapshot efêmero."
                    ),
                    summary=(
                        f"Interface {iface} "
                        + (
                            "presente no snapshot."
                            if presente
                            else "ausente no snapshot."
                        )
                    ),
                )
            except Exception as exc:  # noqa: BLE001
                return ResultadoAnalise(
                    outcome="limitacao",
                    limitations=(
                        f"Consulta interface falhou: {_sanitizar(type(exc).__name__)}."
                    ),
                    summary=f"interface_critica: sem veredito para {iface}.",
                )
        finally:
            # Remove o snapshot do coordenador — retenção do PG não o alcança.
            delete = getattr(sessao, "delete_snapshot", None)
            if callable(delete):
                try:
                    delete(snap_name)
                except Exception as _exc:  # noqa: BLE001
                    # Melhor esforço: falha de delete não altera o veredito.
                    _ = _exc
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
