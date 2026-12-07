"""Validação somente-leitura — controller Cisco CML (Product API).

O alvo é o **controller** CML (HTTPS `/api/v0/…`), não um nó IOS-XE simulado.
Nós IOS-XE continuam na plataforma `ios-xe` (`iosxe.py` + SSH).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from netops_worker.devices.classify import classificar_excecao
from netops_worker.devices.cml_client import abrir_cliente, get_labs, get_system_information
from netops_worker.devices.host_identity_gate import gate_tls
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.tls_identity import fingerprint_tls

# Alias estável para patches de teste (`cml._fingerprint_tls`).
_fingerprint_tls = fingerprint_tls


@dataclass(frozen=True)
class ResultadoCml:
    verdict: str
    duration_ms: int
    sanitized_error: str | None
    observed_fingerprint: str | None
    observed_fingerprint_kind: str | None
    discovery: dict[str, Any] | None


def _extrair_system_information(corpo: Any) -> dict[str, Any]:
    """Campos permitidos do endpoint público — ausência permanece None."""
    if not isinstance(corpo, dict):
        return {
            "target_role": "cml_controller",
            "reported_vendor": "cisco",
            "reported_product": "cml",
            "controller_version": None,
            "controller_ready": None,
            "features_reported": None,
            "labs_visible_count": None,
            "partial": True,
        }
    versao = corpo.get("version")
    if versao is not None and not isinstance(versao, str):
        versao = str(versao)
    ready = corpo.get("ready")
    if ready is not None and not isinstance(ready, bool):
        ready = None
    features = corpo.get("features")
    if features is not None and not isinstance(features, list):
        features = None
    return {
        "target_role": "cml_controller",
        "reported_vendor": "cisco",
        "reported_product": "cml",
        "controller_version": versao,
        "controller_ready": ready,
        "features_reported": features if features is not None else None,
        "labs_visible_count": None,
        "partial": True,
    }


def _contar_labs(corpo: Any) -> int | None:
    if isinstance(corpo, list):
        return len(corpo)
    if isinstance(corpo, dict):
        data = corpo.get("data")
        if isinstance(data, list):
            return len(data)
    return None


def validar(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    incluir_descoberta: bool,
) -> ResultadoCml:
    import time

    inicio = time.monotonic()
    fp = _fingerprint_tls(host, port)

    if auth_method in ("ssh_password", "ssh_key"):
        return ResultadoCml(
            verdict="method_incompatible",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error="controller CML exige HTTPS api_token (JWT) nesta fase",
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )

    if auth_method != "api_token":
        return ResultadoCml(
            verdict="method_incompatible",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=f"método {auth_method} não suportado para controller CML",
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )

    # F1: anti-TOFU TLS — observa FP; autentica só com pin confirmado.
    bloqueio = gate_tls(known_fingerprint, fp, rotulo="do controller CML")
    if bloqueio is not None:
        veredito, msg = bloqueio
        if veredito == "host_identity_untrusted":
            obs: str | None = fp
            kind: str | None = "tls"
        elif known_fingerprint is None:
            obs, kind = fp, ("tls" if fp else None)
        else:
            # Pin conhecido mas FP não observável.
            obs, kind = None, None
        return ResultadoCml(
            verdict=veredito,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=msg,
            observed_fingerprint=obs,
            observed_fingerprint_kind=kind,
            discovery=None,
        )

    timeout_s = timeout_ms / 1000
    token = secret.get("token", "").strip()

    try:
        with abrir_cliente(timeout_s) as cliente:
            r_info = get_system_information(host, port, timeout_s, client=cliente)
    except BaseException as e:  # noqa: BLE001
        return ResultadoCml(
            verdict=classificar_excecao(e),
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )

    if r_info.status_code not in (200, 401, 403):
        return ResultadoCml(
            verdict="unreachable",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=f"system_information respondeu HTTP {r_info.status_code}",
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )

    discovery: dict[str, Any] | None = None
    if incluir_descoberta and r_info.status_code == 200:
        try:
            corpo_info = r_info.json()
        except ValueError:
            corpo_info = None
        discovery = _extrair_system_information(corpo_info)
        discovery["raw_redacted"] = sanitizar(r_info.text[:4000])

    if not token:
        if r_info.status_code != 200:
            veredito_info = (
                "auth_failure"
                if r_info.status_code == 401
                else "insufficient_authorization"
            )
            return ResultadoCml(
                verdict=veredito_info,
                duration_ms=int((time.monotonic() - inicio) * 1000),
                sanitized_error=None,
                observed_fingerprint=fp,
                observed_fingerprint_kind="tls" if fp else None,
                discovery=discovery,
            )
        return ResultadoCml(
            verdict="success",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )

    try:
        with abrir_cliente(timeout_s) as cliente:
            r_labs = get_labs(host, port, token, timeout_s, client=cliente)
    except BaseException as e:  # noqa: BLE001
        return ResultadoCml(
            verdict=classificar_excecao(e),
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )

    if r_labs.status_code == 401:
        return ResultadoCml(
            verdict="auth_failure",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )
    if r_labs.status_code == 403:
        return ResultadoCml(
            verdict="insufficient_authorization",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )
    if r_labs.status_code != 200:
        return ResultadoCml(
            verdict="unreachable",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=f"labs respondeu HTTP {r_labs.status_code}",
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )

    if incluir_descoberta and discovery is not None:
        try:
            corpo_labs = r_labs.json()
        except ValueError:
            corpo_labs = None
        labs_count = _contar_labs(corpo_labs)
        # Contagem só é completa quando o formato é conhecido; Unknown permanece None.
        discovery = {
            **discovery,
            "labs_visible_count": labs_count,
            "partial": labs_count is None,
        }
        discovery["raw_redacted"] = sanitizar(
            (discovery.get("raw_redacted") or "") + "\n" + r_labs.text[:2000],
        )

    return ResultadoCml(
        verdict="success",
        duration_ms=int((time.monotonic() - inicio) * 1000),
        sanitized_error=None,
        observed_fingerprint=fp,
        observed_fingerprint_kind="tls" if fp else None,
        discovery=discovery,
    )
