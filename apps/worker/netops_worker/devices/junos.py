"""Validação somente-leitura Juniper Junos (T447).

Invariantes F1 / C2 (paridade IOS-XE):
- Sem pin SSH conhecido: host_identity_pending (anti-TOFU; observa FP sem autenticar).
- api_token → method_incompatible (plataforma exige SSH nesta fase).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.ssh_trusted import conectar_ssh, fingerprint_ssh


@dataclass(frozen=True)
class ResultadoJunos:
    verdict: str
    duration_ms: int
    sanitized_error: str | None
    observed_fingerprint: str | None
    observed_fingerprint_kind: str | None
    discovery: dict[str, Any] | None


def validar(
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    incluir_descoberta: bool,
) -> ResultadoJunos:
    import time

    inicio = time.monotonic()
    timeout_s = timeout_ms / 1000

    if auth_method == "api_token":
        return ResultadoJunos(
            verdict="method_incompatible",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error="plataforma junos exige SSH nesta fase",
            observed_fingerprint=None,
            observed_fingerprint_kind=None,
            discovery=None,
        )

    # Anti-TOFU SSH — observa FP sem autenticar (paridade IOS-XE / C2).
    bloqueio = gate_ssh_sem_pin(known_fingerprint, rotulo="Junos")
    if bloqueio is not None:
        veredito, msg = bloqueio
        fp_obs = fingerprint_ssh(host, port, timeout_s)
        return ResultadoJunos(
            verdict=veredito,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=msg,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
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
        return ResultadoJunos(
            verdict=erro,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=sanitized,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    if cliente is None:
        return ResultadoJunos(
            verdict="unreachable",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    discovery: dict[str, Any] | None = None
    if incluir_descoberta:
        try:
            _, stdout, stderr = cliente.exec_command("show version", timeout=timeout_s)
            bruto = stdout.read().decode("utf-8", errors="replace")
            codigo = stdout.channel.recv_exit_status()
            if codigo > 0:
                cliente.close()
                return ResultadoJunos(
                    verdict="insufficient_authorization",
                    duration_ms=int((time.monotonic() - inicio) * 1000),
                    sanitized_error=None,
                    observed_fingerprint=fp_obs,
                    observed_fingerprint_kind="ssh",
                    discovery=None,
                )
            discovery = _parse_show_version(bruto) if bruto.strip() else {"partial": True}
            _ = stderr.read()
        except Exception:  # noqa: BLE001
            discovery = {"partial": True}
    cliente.close()

    return ResultadoJunos(
        verdict="success",
        duration_ms=int((time.monotonic() - inicio) * 1000),
        sanitized_error=None,
        observed_fingerprint=fp_obs,
        observed_fingerprint_kind="ssh" if fp_obs else None,
        discovery=discovery,
    )


def _parse_show_version(texto: str) -> dict[str, Any]:
    hostname = None
    modelo = None
    versao = None
    serial = None
    for linha in texto.splitlines():
        t = linha.strip()
        tl = t.lower()
        if tl.startswith("hostname:"):
            hostname = t.split(":", 1)[-1].strip()
        elif tl.startswith("model:"):
            modelo = t.split(":", 1)[-1].strip()
        elif "junos" in tl and versao is None:
            versao = t
        elif tl.startswith("serial number:"):
            serial = t.split(":", 1)[-1].strip()
    return {
        "reported_hostname": hostname,
        "reported_vendor": "juniper",
        "reported_model": modelo,
        "os_version": versao,
        "serial_number": serial,
        "uptime_seconds": None,
        "interface_count": None,
        "partial": False,
        "raw_redacted": sanitizar(texto[:4000]),
    }
