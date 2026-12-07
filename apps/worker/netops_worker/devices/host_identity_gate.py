"""Gates anti-TOFU comuns — sem autenticar antes do pin confirmado.

Padrão F1 (CML / Forti / IOS-XE) e SC-134-R: sem fingerprint conhecido →
`host_identity_pending`; divergência → `host_identity_untrusted`; pin
conhecido mas não observável → `host_identity_pending` (fail-closed).
"""

from __future__ import annotations

from typing import Literal

VereditoGate = Literal["host_identity_pending", "host_identity_untrusted"]


def gate_tls(
    known_fingerprint: str | None,
    observed: str | None,
    *,
    rotulo: str,
) -> tuple[VereditoGate, str] | None:
    """Bloqueio TLS antes de HTTP auth. None = pode autenticar."""
    if not known_fingerprint:
        return (
            "host_identity_pending",
            f"fingerprint TLS {rotulo} ainda não confirmado",
        )
    if observed and observed != known_fingerprint:
        return (
            "host_identity_untrusted",
            "certificado TLS diverge do registrado",
        )
    if not observed:
        return (
            "host_identity_pending",
            f"fingerprint TLS {rotulo} não observável para confirmar pin",
        )
    return None


def gate_ssh_sem_pin(
    known_fingerprint: str | None,
    *,
    rotulo: str,
) -> tuple[VereditoGate, str] | None:
    """Sem pin SSH conhecido: não autenticar (anti-TOFU)."""
    if known_fingerprint:
        return None
    return (
        "host_identity_pending",
        f"fingerprint SSH {rotulo} ainda não confirmado",
    )
