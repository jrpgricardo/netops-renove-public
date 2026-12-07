"""Validação somente-leitura MikroTik RouterOS (T448)."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Any

import httpx

from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin, gate_tls
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.ssh_trusted import conectar_ssh, fingerprint_ssh
from netops_worker.devices.tls_identity import fingerprint_tls

# Alias estável para patches de teste e para routeros_vlan_live.
_fingerprint_tls = fingerprint_tls


@dataclass(frozen=True)
class ResultadoRouteros:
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
) -> ResultadoRouteros:
    inicio = time.monotonic()
    # B-034: RouterOS REST oficial = HTTP Basic Auth. Bearer/api_token é incompatível.
    if auth_method == "api_token":
        return ResultadoRouteros(
            verdict="method_incompatible",
            duration_ms=_duracao_ms(inicio),
            sanitized_error="RouterOS REST exige https_basic (Basic Auth), não api_token",
            observed_fingerprint=None,
            observed_fingerprint_kind=None,
            discovery=None,
        )
    if auth_method == "https_basic":
        return _validar_https_basic(
            host,
            port,
            secret.get("username", ""),
            secret.get("password", ""),
            timeout_ms,
            inicio,
            known_fingerprint,
            incluir_descoberta,
        )
    return _validar_ssh(
        host, port, auth_method, secret, known_fingerprint, timeout_ms, inicio, incluir_descoberta,
    )


def _validar_https_basic(
    host: str,
    port: int,
    username: str,
    password: str,
    timeout_ms: int,
    inicio: float,
    known_fingerprint: str | None,
    incluir_descoberta: bool,
) -> ResultadoRouteros:
    fp = _fingerprint_tls(host, port)
    # Alinhado a F1 (CML/Forti): anti-TOFU no worker — sem autenticar antes do pin.
    bloqueio = gate_tls(known_fingerprint, fp, rotulo="RouterOS")
    if bloqueio is not None:
        veredito, msg = bloqueio
        if veredito == "host_identity_untrusted":
            obs: str | None = fp
            kind: str | None = "tls"
        elif known_fingerprint is None:
            obs, kind = fp, ("tls" if fp else None)
        else:
            obs, kind = None, None
        return ResultadoRouteros(
            verdict=veredito,
            duration_ms=_duracao_ms(inicio),
            sanitized_error=msg,
            observed_fingerprint=obs,
            observed_fingerprint_kind=kind,
            discovery=None,
        )

    url = f"https://{host}:{port}/rest/system/resource"
    try:
        # verify=False: fingerprint SHA-256 do peer é a garantia (ADR-0019),
        # não a CA pública. Basic Auth só em memória no auth=(user, pass).
        with httpx.Client(verify=False, timeout=timeout_ms / 1000) as cliente:  # noqa: S501
            r = cliente.get(url, auth=(username, password))
        if r.status_code == 401:
            return ResultadoRouteros(
                verdict="auth_failure",
                duration_ms=_duracao_ms(inicio),
                sanitized_error=None,
                observed_fingerprint=fp,
                observed_fingerprint_kind="tls" if fp else None,
                discovery=None,
            )
        if r.status_code == 403:
            return ResultadoRouteros(
                verdict="insufficient_authorization",
                duration_ms=_duracao_ms(inicio),
                sanitized_error=None,
                observed_fingerprint=fp,
                observed_fingerprint_kind="tls" if fp else None,
                discovery=None,
            )
        if r.status_code != 200:
            return ResultadoRouteros(
                verdict="unreachable",
                duration_ms=_duracao_ms(inicio),
                sanitized_error=f"API respondeu HTTP {r.status_code}",
                observed_fingerprint=fp,
                observed_fingerprint_kind="tls" if fp else None,
                discovery=None,
            )
        discovery = None
        if incluir_descoberta:
            corpo = r.json()
            if isinstance(corpo, list) and corpo:
                corpo = corpo[0]
            discovery = _parse_resource(corpo if isinstance(corpo, dict) else {})
        return ResultadoRouteros(
            verdict="success",
            duration_ms=_duracao_ms(inicio),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=discovery,
        )
    except Exception as e:  # noqa: BLE001
        from netops_worker.devices.classify import classificar_excecao

        return ResultadoRouteros(
            verdict=classificar_excecao(e),
            duration_ms=_duracao_ms(inicio),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="tls" if fp else None,
            discovery=None,
        )


def _validar_ssh(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    inicio: float,
    incluir_descoberta: bool,
) -> ResultadoRouteros:
    timeout_s = timeout_ms / 1000
    # Anti-TOFU SSH — observa FP sem autenticar (paridade IOS-XE / Forti SSH).
    bloqueio = gate_ssh_sem_pin(known_fingerprint, rotulo="RouterOS")
    if bloqueio is not None:
        veredito, msg = bloqueio
        fp_obs = fingerprint_ssh(host, port, timeout_s)
        return ResultadoRouteros(
            verdict=veredito,
            duration_ms=_duracao_ms(inicio),
            sanitized_error=msg,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    fp = fingerprint_ssh(host, port, timeout_s)
    if fp and known_fingerprint and fp != known_fingerprint:
        return ResultadoRouteros(
            verdict="host_identity_untrusted",
            duration_ms=_duracao_ms(inicio),
            sanitized_error="identidade SSH diverge da registrada",
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh",
            discovery=None,
        )

    cliente, fp_obs, erro = conectar_ssh(
        host, port, auth_method, secret, known_fingerprint, timeout_s,
    )
    if erro is not None:
        sanitized = (
            "identidade SSH diverge da registrada"
            if erro == "host_identity_untrusted"
            else None
        )
        return ResultadoRouteros(
            verdict=erro,
            duration_ms=_duracao_ms(inicio),
            sanitized_error=sanitized,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    if cliente is None:
        return ResultadoRouteros(
            verdict="unreachable",
            duration_ms=_duracao_ms(inicio),
            sanitized_error=None,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    discovery: dict[str, Any] | None = None
    if incluir_descoberta:
        try:
            _, stdout, _ = cliente.exec_command("/system resource print", timeout=timeout_s)
            bruto = stdout.read().decode("utf-8", errors="replace")
            codigo = stdout.channel.recv_exit_status()
            if codigo > 0 or not bruto.strip():
                discovery = {"partial": True}
            else:
                discovery = _parse_resource_texto(bruto)
        except Exception:  # noqa: BLE001
            discovery = {"partial": True}
    cliente.close()
    return ResultadoRouteros(
        verdict="success",
        duration_ms=_duracao_ms(inicio),
        sanitized_error=None,
        observed_fingerprint=fp_obs,
        observed_fingerprint_kind="ssh" if fp_obs else None,
        discovery=discovery,
    )


_UPTIME_TEXTO = re.compile(
    r"^(?:(?P<w>\d+)w)?(?:(?P<d>\d+)d)?(?:(?P<h>\d+)h)?(?:(?P<m>\d+)m)?(?:(?P<s>\d+)s)?$",
    re.IGNORECASE,
)
_UPTIME_UNIDADES = (("w", 604_800), ("d", 86_400), ("h", 3_600), ("m", 60), ("s", 1))
_CHAVES_SERIAL_FABRICA = ("serial-number", "factory-serial-number", "serial")


def _serial_number_de_campos(campos: dict[str, Any]) -> str | None:
    for chave in _CHAVES_SERIAL_FABRICA:
        bruto = campos.get(chave)
        if bruto is None:
            continue
        texto = str(bruto).strip()
        if texto:
            return texto
    return None


def _envelope_discovery(
    *,
    hostname: str | None,
    model: str | None,
    version: str | None,
    serial: str | None,
    uptime: int | None,
    bruto: str,
) -> dict[str, Any]:
    # partial: campos de identidade ausentes (paridade Forti); uptime opcional.
    partial = any(v is None for v in (hostname, model, version))
    return {
        "reported_hostname": hostname,
        "reported_vendor": "mikrotik",
        "reported_model": model,
        "os_version": version,
        "serial_number": serial,
        "uptime_seconds": uptime,
        "interface_count": None,
        "partial": partial,
        "raw_redacted": sanitizar(bruto[:4000]),
    }


def _parse_resource(corpo: dict[str, Any]) -> dict[str, Any]:
    hostname = corpo.get("board-name") or corpo.get("platform")
    if hostname is not None:
        hostname = str(hostname).strip() or None
    model = corpo.get("board-name")
    if model is not None:
        model = str(model).strip() or None
    version = corpo.get("version")
    if version is not None:
        version = str(version).strip() or None
    return _envelope_discovery(
        hostname=hostname,
        model=model,
        version=version,
        serial=_serial_number_de_campos(corpo),
        uptime=_uptime_segundos(corpo.get("uptime")),
        bruto=str(corpo),
    )


def _parse_resource_texto(texto: str) -> dict[str, Any]:
    campos: dict[str, str] = {}
    for linha in texto.splitlines():
        if ":" not in linha:
            continue
        chave, valor = linha.split(":", 1)
        campos[chave.strip()] = valor.strip()
    hostname = campos.get("board-name") or campos.get("platform")
    return _envelope_discovery(
        hostname=hostname,
        model=campos.get("board-name"),
        version=campos.get("version"),
        serial=_serial_number_de_campos(campos),
        uptime=_uptime_segundos(campos.get("uptime")),
        bruto=texto,
    )


def _uptime_segundos(valor: object) -> int | None:
    if valor is None:
        return None
    if isinstance(valor, (int, float)):
        return int(valor)
    texto = str(valor).strip()
    if not texto:
        return None
    if texto.isdigit():
        return int(texto)
    coincidencia = _UPTIME_TEXTO.fullmatch(texto)
    if not coincidencia:
        return None
    grupos = coincidencia.groupdict()
    if not any(grupos.values()):
        return None
    total = 0
    for unidade, fator in _UPTIME_UNIDADES:
        parte = grupos.get(unidade)
        if parte is not None:
            total += int(parte) * fator
    return total
