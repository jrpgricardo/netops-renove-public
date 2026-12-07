"""Validação somente-leitura Cisco IOS-XE (T434 / F1 SC-CML-R nó).

Invariantes F1 (design 2026-09-21):
- Controller CML ≠ nó IOS-XE — este módulo não importa CML nem JWT.
- Credencial do nó: ssh_password / ssh_key; api_token → method_incompatible.
- Sem pin SSH conhecido: host_identity_pending (anti-TOFU; observa FP sem autenticar).
- Discovery: único comando RO; sem enable / configure / write.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin
from netops_worker.devices.sanitize import sanitizar
from netops_worker.devices.ssh_trusted import conectar_ssh, fingerprint_ssh

# Único comando de discovery permitido em F1 — mutação = F2 / fora.
RO_DISCOVERY_COMMAND = "show version"


@dataclass(frozen=True)
class ResultadoIosXe:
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
) -> ResultadoIosXe:
    import time

    inicio = time.monotonic()
    # JWT / api_token do controller CML não cabem no nó IOS-XE.
    if auth_method == "api_token":
        return ResultadoIosXe(
            verdict="method_incompatible",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error="plataforma IOS-XE exige SSH nesta fase",
            observed_fingerprint=None,
            observed_fingerprint_kind=None,
            discovery=None,
        )

    timeout_s = timeout_ms / 1000
    # F1 SSH: exige pin prévio (anti-TOFU) — observa FP sem autenticar.
    bloqueio = gate_ssh_sem_pin(known_fingerprint, rotulo="IOS-XE")
    if bloqueio is not None:
        veredito, msg = bloqueio
        fp_obs = fingerprint_ssh(host, port, timeout_s)
        return ResultadoIosXe(
            verdict=veredito,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=msg,
            observed_fingerprint=fp_obs,
            observed_fingerprint_kind="ssh" if fp_obs else None,
            discovery=None,
        )

    cliente, fp, erro_conexao = conectar_ssh(
        host, port, auth_method, secret, known_fingerprint, timeout_s,
    )
    if erro_conexao == "host_identity_untrusted":
        return ResultadoIosXe(
            verdict=erro_conexao,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error="identidade SSH diverge da registrada",
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )
    if erro_conexao:
        return ResultadoIosXe(
            verdict=erro_conexao,
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )
    if cliente is None:
        return ResultadoIosXe(
            verdict="unreachable",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=None,
            observed_fingerprint=fp,
            observed_fingerprint_kind="ssh" if fp else None,
            discovery=None,
        )

    discovery: dict[str, Any] | None = None
    if incluir_descoberta:
        try:
            _, stdout, stderr = cliente.exec_command(
                RO_DISCOVERY_COMMAND, timeout=timeout_ms / 1000,
            )
            bruto = stdout.read().decode("utf-8", errors="replace")
            codigo = stdout.channel.recv_exit_status()
            if codigo > 0:
                cliente.close()
                return ResultadoIosXe(
                    verdict="insufficient_authorization",
                    duration_ms=int((time.monotonic() - inicio) * 1000),
                    sanitized_error=None,
                    observed_fingerprint=fp,
                    observed_fingerprint_kind="ssh",
                    discovery=None,
                )
            discovery = _parse_show_version(bruto) if bruto.strip() else {"partial": True}
            _ = stderr.read()
        except Exception:  # noqa: BLE001
            discovery = {"partial": True}
    cliente.close()

    return ResultadoIosXe(
        verdict="success",
        duration_ms=int((time.monotonic() - inicio) * 1000),
        sanitized_error=None,
        observed_fingerprint=fp,
        observed_fingerprint_kind="ssh",
        discovery=discovery,
    )


def _parse_show_version(texto: str) -> dict[str, Any]:
    linhas = texto.splitlines()
    hostname = None
    versao = None
    serial = None
    for linha in linhas:
        t = linha.strip()
        if t.lower().startswith("hostname"):
            hostname = t.split()[-1]
        if "version" in t.lower() and versao is None and "cisco" in t.lower():
            versao = t.split(",")[0].replace("Cisco IOS XE Software, Version", "").strip()
        if "processor board id" in t.lower():
            serial = t.split()[-1]
    bruto = sanitizar(texto[:4000])
    # partial: identidade incompleta (paridade Forti); model/uptime ficam None nesta fase.
    partial = any(v is None for v in (hostname, versao, serial))
    return {
        "reported_hostname": hostname,
        "reported_vendor": "cisco",
        "reported_model": None,
        "os_version": versao,
        "serial_number": serial,
        "uptime_seconds": None,
        "interface_count": None,
        "partial": partial,
        "raw_redacted": bruto,
        # Envelope de nó — nunca target_role do controller CML.
        "target_role": "iosxe_node",
    }
