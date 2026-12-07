"""Validação somente-leitura FortiOS (T435, F1 SC-FTG-R)."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any

import httpx

from netops_worker.devices.classify import classificar_excecao
from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin, gate_tls
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.ssh_trusted import conectar_ssh, fingerprint_ssh
from netops_worker.devices.tls_identity import fingerprint_tls

# Alias estável para patches de teste (`fortios._fingerprint_tls`).
_fingerprint_tls = fingerprint_tls


@dataclass(frozen=True)
class ResultadoFortios:
    verdict: str
    duration_ms: int
    sanitized_error: str | None
    observed_fingerprint: str | None
    observed_fingerprint_kind: str | None
    discovery: dict[str, Any] | None


def _duracao_ms(inicio: float) -> int:
    return int((time.monotonic() - inicio) * 1000)


def validar(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    incluir_descoberta: bool,
) -> ResultadoFortios:
    inicio = time.monotonic()
    fp = _fingerprint_tls(host, port)

    if auth_method not in ("api_token", "ssh_password", "ssh_key"):
        return ResultadoFortios(
            verdict="method_incompatible",
            duration_ms=_duracao_ms(inicio),
            sanitized_error=f"método {auth_method} incompatível com FortiOS F1",
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )

    # F1 HTTPS: pin TLS obrigatório (anti-TOFU) antes de usar api_token.
    if auth_method == "api_token":
        bloqueio = gate_tls(known_fingerprint, fp, rotulo="FortiOS")
        if bloqueio is not None:
            veredito, msg = bloqueio
            if veredito == "host_identity_untrusted":
                obs: str | None = fp
                kind: str | None = "tls"
            elif known_fingerprint is None:
                obs, kind = fp, ("tls" if fp else None)
            else:
                obs, kind = None, None
            return ResultadoFortios(
                verdict=veredito,
                duration_ms=_duracao_ms(inicio),
                sanitized_error=msg,
                observed_fingerprint=obs,
                observed_fingerprint_kind=kind,
                discovery=None,
            )

    # F1 SSH: exige pin prévio (anti-TOFU) — observa FP SSH sem autenticar.
    if auth_method in ("ssh_password", "ssh_key"):
        bloqueio_ssh = gate_ssh_sem_pin(known_fingerprint, rotulo="FortiOS")
        if bloqueio_ssh is not None:
            veredito, msg = bloqueio_ssh
            timeout_s = timeout_ms / 1000
            fp_ssh = fingerprint_ssh(host, port, timeout_s)
            return ResultadoFortios(
                verdict=veredito,
                duration_ms=_duracao_ms(inicio),
                sanitized_error=msg,
                observed_fingerprint=fp_ssh,
                observed_fingerprint_kind="ssh" if fp_ssh else None,
                discovery=None,
            )

    if auth_method == "api_token":
        return _validar_api(
            host,
            port,
            secret.get("token", ""),
            timeout_ms,
            inicio,
            fp,
            incluir_descoberta,
        )

    return _validar_ssh(
        host,
        port,
        auth_method,
        secret,
        timeout_ms,
        inicio,
        known_fingerprint,
        incluir_descoberta,
    )


def _resultado_http(
    *,
    verdict: str,
    inicio: float,
    fp: str | None,
    sanitized_error: str | None = None,
    discovery: dict[str, Any] | None = None,
) -> ResultadoFortios:
    return ResultadoFortios(
        verdict=verdict,
        duration_ms=_duracao_ms(inicio),
        sanitized_error=sanitized_error,
        observed_fingerprint=fp,
        observed_fingerprint_kind="tls" if fp else None,
        discovery=discovery,
    )


def _validar_api(
    host: str,
    port: int,
    token: str,
    timeout_ms: int,
    inicio: float,
    fp: str | None,
    incluir_descoberta: bool,
) -> ResultadoFortios:
    url = f"https://{host}:{port}/api/v2/monitor/system/status"
    try:
        with httpx.Client(verify=False, timeout=timeout_ms / 1000) as cliente:  # noqa: S501
            r = cliente.get(url, headers={"Authorization": f"Bearer {token}"})
    except BaseException as e:  # noqa: BLE001
        return _resultado_http(
            verdict=classificar_excecao(e),
            inicio=inicio,
            fp=fp,
        )

    if r.status_code == 401:
        return _resultado_http(verdict="auth_failure", inicio=inicio, fp=fp)
    if r.status_code == 403:
        return _resultado_http(
            verdict="insufficient_authorization",
            inicio=inicio,
            fp=fp,
        )
    if r.status_code == 404:
        return _resultado_http(
            verdict="unreachable",
            inicio=inicio,
            fp=fp,
            sanitized_error="API respondeu HTTP 404",
        )
    if r.status_code != 200:
        return _resultado_http(
            verdict="unreachable",
            inicio=inicio,
            fp=fp,
            sanitized_error=f"API respondeu HTTP {r.status_code}",
        )

    discovery = None
    if incluir_descoberta:
        discovery = _montar_discovery_api(r)
    return _resultado_http(
        verdict="success",
        inicio=inicio,
        fp=fp,
        discovery=discovery,
    )


def _montar_discovery_api(r: httpx.Response) -> dict[str, Any]:
    """Discovery sanitizada — Authorization / Bearer nunca entram no envelope."""
    try:
        corpo = r.json()
    except (ValueError, TypeError):
        corpo = None

    results: dict[str, Any] = {}
    if isinstance(corpo, dict):
        bruto_results = corpo.get("results", corpo)
        if isinstance(bruto_results, dict):
            results = bruto_results

    discovery = _parse_monitor_status(results)
    texto_bruto = ""
    bruto = getattr(r, "text", None)
    if isinstance(bruto, str):
        texto_bruto = bruto[:4000]
    elif corpo is not None:
        texto_bruto = json.dumps(corpo, default=str)[:4000]
    discovery["raw_redacted"] = sanitizar(texto_bruto)
    # Guarda explícita: token/Authorization não podem sobreviver à sanitização.
    redigido = discovery.get("raw_redacted") or ""
    if "Authorization" in redigido or "Bearer " in redigido:
        discovery["raw_redacted"] = "[redigido]"
    return discovery


def _validar_ssh(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    timeout_ms: int,
    inicio: float,
    known_fingerprint: str | None,
    incluir_descoberta: bool,
) -> ResultadoFortios:
    timeout_s = timeout_ms / 1000
    cliente, fp, erro_conexao = conectar_ssh(
        host, port, auth_method, secret, known_fingerprint, timeout_s,
    )
    if erro_conexao == "host_identity_untrusted":
        return ResultadoFortios(
            verdict=erro_conexao,
            duration_ms=_duracao_ms(inicio),
            sanitized_error="identidade SSH diverge da registrada",
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )
    if erro_conexao:
        return ResultadoFortios(
            verdict=erro_conexao,
            duration_ms=_duracao_ms(inicio),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )
    if cliente is None:
        return ResultadoFortios(
            verdict="unreachable",
            duration_ms=_duracao_ms(inicio),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )

    discovery = None
    if incluir_descoberta:
        try:
            _, stdout, _ = cliente.exec_command("get system status", timeout=timeout_ms / 1000)
            bruto = stdout.read().decode("utf-8", errors="replace")
            hostname = _extrair(bruto, "Hostname:")
            model = _extrair(bruto, "Version:")
            version = _extrair(bruto, "Version:")
            serial = _extrair(bruto, "Serial-Number:")
            vdom = _extrair(bruto, "Virtual Domain:") or _extrair(bruto, "VDOM:")
            discovery = {
                "reported_hostname": hostname,
                "reported_vendor": "fortinet",
                "reported_model": model,
                "os_version": version,
                "serial_number": serial,
                "vdom": vdom,
                "uptime_seconds": None,
                "interface_count": None,
                "partial": any(v is None for v in (hostname, model, version, serial)),
                "raw_redacted": sanitizar(bruto[:4000]),
            }
        except Exception:  # noqa: BLE001
            discovery = {"partial": True}
    cliente.close()
    return ResultadoFortios(
        verdict="success",
        duration_ms=_duracao_ms(inicio),
        sanitized_error=None,
        observed_fingerprint=fp,
        observed_fingerprint_kind="ssh",
        discovery=discovery,
    )


def _extrair(texto: str, chave: str) -> str | None:
    for linha in texto.splitlines():
        if chave in linha:
            return linha.split(":", 1)[-1].strip()
    return None


def _parse_monitor_status(results: dict[str, Any]) -> dict[str, Any]:
    """Parser sanitizado — ausente → None; vdom opcional; partial se incompleto.

    Não inventa valores: string vazia, tipo composto ou chave ausente → None.
    `reported_vendor` é constante da plataforma FortiOS, não vem do payload.
    """

    def _str(chave: str) -> str | None:
        bruto = results.get(chave)
        if bruto is None or isinstance(bruto, (dict, list, bool)):
            return None
        texto = str(bruto).strip()
        return texto or None

    uptime = results.get("uptime")
    uptime_s: int | None
    if isinstance(uptime, bool):
        # bool é subclass de int — rejeitar para não inventar 0/1.
        uptime_s = None
    elif isinstance(uptime, (int, float)):
        uptime_s = int(uptime)
    elif isinstance(uptime, str) and uptime.strip().isdigit():
        uptime_s = int(uptime.strip())
    else:
        uptime_s = None

    hostname = _str("hostname")
    model = _str("model")
    version = _str("version")
    serial = _str("serial")
    # Tolerante: inclui vdom quando a API devolve; ausência → None (não inventa).
    vdom = _str("vdom")
    partial = any(v is None for v in (hostname, model, version, serial, uptime_s))
    return {
        "reported_hostname": hostname,
        "reported_vendor": "fortinet",
        "reported_model": model,
        "os_version": version,
        "serial_number": serial,
        "vdom": vdom,
        "uptime_seconds": uptime_s,
        "interface_count": None,
        "partial": partial,
    }
