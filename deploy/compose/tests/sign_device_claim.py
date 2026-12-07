"""Assina claim de validação de dispositivo (probe-v3, T454).

Estende sign_claim.py com device_id e jti fixos para testes de replay.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import time
import urllib.request


def b64url(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).decode().rstrip("=")


def api(caminho: str, corpo: dict | None = None) -> dict:
    req = urllib.request.Request(
        f"{os.environ['BAO_ADDR']}/v1/{caminho}",
        data=json.dumps(corpo).encode() if corpo else None,
        headers={"X-Vault-Token": os.environ["BAO_TOKEN"], "Content-Type": "application/json"},
        method="POST" if corpo else "GET",
    )
    with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310
        return json.loads(r.read())


def main() -> int:
    chave = os.environ.get("BAO_CLAIM_KEY", "netops-claim")
    audiencia = sys.argv[1]
    acoes = json.loads(sys.argv[2])
    escopo = json.loads(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] not in ("", "-") else None
    device_id = sys.argv[4] if len(sys.argv) > 4 else None
    jti = sys.argv[5] if len(sys.argv) > 5 else f"e2e-dev-{int(time.time())}"

    versao = int(api(f"transit/keys/{chave}")["data"]["latest_version"])
    agora = int(time.time())

    cabecalho = {"alg": "EdDSA", "typ": "JWT", "kid": f"netops-claim:v{versao}"}
    corpo = {
        "iss": "netops-web",
        "aud": audiencia,
        "sub": "worker-1",
        "actions": acoes,
        **({"scope": escopo} if escopo else {}),
        **({"device_id": device_id} if device_id else {}),
        "correlation_id": "c-dev-e2e",
        "jti": jti,
        "iat": agora,
        "nbf": agora - 60,
        "exp": agora + 120,
    }
    assinado = f"{b64url(json.dumps(cabecalho).encode())}.{b64url(json.dumps(corpo).encode())}"
    resposta = api(
        f"transit/sign/{chave}",
        {"input": base64.b64encode(assinado.encode()).decode()},
    )
    bruta = resposta["data"]["signature"]
    assinatura = base64.b64decode(bruta.split(":", 2)[2])
    print(f"{assinado}.{b64url(assinatura)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
