"""Orquestrador dos simuladores de dispositivo — onze estados ADR-0021 (T433)."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import paramiko
from servidor_fortios import ModoFortios
from servidor_fortios import iniciar as iniciar_fortios
from servidor_junos import ModoJunos
from servidor_junos import iniciar as iniciar_junos
from servidor_routeros import ModoRouterosAPI, ModoRouterosSSH
from servidor_routeros import iniciar_api as iniciar_routeros_api
from servidor_routeros import iniciar_ssh as iniciar_routeros_ssh
from servidor_ssh import ModoSSH, carregar_chave, gerar_chave
from servidor_ssh import iniciar as iniciar_ssh


def _openssl_cert(crt: Path, key: Path, cn: str, dias: int) -> None:
    # Argumentos fixos do simulado — sem entrada de usuário.
    subprocess.run(  # noqa: S603
        [
            "/usr/bin/openssl", "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes",
            "-keyout", str(key), "-out", str(crt),
            "-days", str(dias), "-subj", f"/CN={cn}",
        ],
        check=True,
        capture_output=True,
    )


def main() -> int:
    # tmpfs do contêiner de teste; chaves efêmeras da sessão.
    base = Path(os.environ.get("SIM_CHAVES", "/tmp/sim-chaves"))  # noqa: S108
    base.mkdir(parents=True, exist_ok=True)
    chave_a = base / "host_a"
    chave_b = base / "host_b"
    if not chave_a.exists():
        gerar_chave(str(chave_a))
    if not chave_b.exists():
        gerar_chave(str(chave_b))

    cert_ok = base / "fortios-ok.crt"
    cert_ok_key = base / "fortios-ok.key"
    if not cert_ok.exists():
        _openssl_cert(cert_ok, cert_ok_key, "fortios-ok", 365)

    cert_ros = base / "routeros-ok.crt"
    cert_ros_key = base / "routeros-ok.key"
    if not cert_ros.exists():
        _openssl_cert(cert_ros, cert_ros_key, "routeros-ok", 365)

    modos_ssh: list[tuple[ModoSSH, paramiko.RSAKey]] = [
        (ModoSSH("success", 2201), carregar_chave(str(chave_a))),
        (ModoSSH("auth_failure", 2202, auth_ok=False), carregar_chave(str(chave_a))),
        (ModoSSH("insufficient", 2203, permite_exec=False), carregar_chave(str(chave_a))),
        (ModoSSH("timeout", 2204, atraso_s=8.0), carregar_chave(str(chave_a))),
        (ModoSSH("hostkey_a", 2205), carregar_chave(str(chave_a))),
        (ModoSSH("hostkey_b", 2206), carregar_chave(str(chave_b))),
    ]

    for modo, chave in modos_ssh:
        threading.Thread(target=iniciar_ssh, args=(modo, chave), daemon=True).start()

    cert_tls = (str(cert_ok), str(cert_ok_key))
    modos_api = [
        ModoFortios("success", 8450, cert=cert_tls),
        ModoFortios("auth_failure", 8451, status=401, exige_token=False, cert=cert_tls),
        ModoFortios("insufficient", 8452, status=403, exige_token=False, cert=cert_tls),
        # Sem TLS: cliente HTTPS recebe resposta em texto claro → tls_or_cert_error
        ModoFortios("tls_error", 8453, cert=None),
        ModoFortios("timeout", 8454, lento=True, cert=cert_tls),
    ]
    for modo in modos_api:
        threading.Thread(target=iniciar_fortios, args=(modo,), daemon=True).start()

    chave_junos = carregar_chave(str(chave_a))
    modos_junos = [
        ModoJunos("success", 2211),
        ModoJunos("partial", 2212, resposta_vazia=True),
    ]
    for modo in modos_junos:
        threading.Thread(target=iniciar_junos, args=(modo, chave_junos), daemon=True).start()

    modos_ros_ssh = [
        ModoRouterosSSH("success", 2221),
        ModoRouterosSSH("partial", 2222, resposta_vazia=True),
    ]
    for modo in modos_ros_ssh:
        threading.Thread(target=iniciar_routeros_ssh, args=(modo, chave_junos), daemon=True).start()

    cert_ros_tls = (str(cert_ros), str(cert_ros_key))
    modos_ros_api = [
        ModoRouterosAPI("success", 8460, cert=cert_ros_tls),
    ]
    for modo in modos_ros_api:
        threading.Thread(target=iniciar_routeros_api, args=(modo,), daemon=True).start()

    print("simuladores-dispositivo prontos", flush=True)
    threading.Event().wait()
    return 0


if __name__ == "__main__":
    sys.exit(main())
