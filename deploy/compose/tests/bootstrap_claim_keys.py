"""Bootstrap Transit + materializa claim-keys (T454 / OpenBao efêmero em testes)."""

from __future__ import annotations

import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

CHAVE = os.environ.get("BAO_CLAIM_KEY", "netops-claim")


def api(method: str, path: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        f"{os.environ['BAO_ADDR']}/v1/{path}",
        data=data,
        headers={
            "X-Vault-Token": os.environ["BAO_TOKEN"],
            "Content-Type": "application/json",
        },
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        # POST idempotente: mount/chave já existem
        if method == "POST" and e.code in (400, 404):
            return {}
        raise


def main() -> int:
    destino = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/out")
    destino.mkdir(parents=True, exist_ok=True)

    api("POST", "sys/mounts/transit", {"type": "transit"})
    api(
        "POST",
        f"transit/keys/{CHAVE}",
        {"type": "ed25519", "exportable": False, "allow_plaintext_backup": False},
    )
    resposta = api("GET", f"transit/keys/{CHAVE}")
    chaves = resposta.get("data", {}).get("keys")
    if not chaves:
        print("falha: chave transit ausente após bootstrap", file=sys.stderr)
        return 1
    for versao, dados in chaves.items():
        pub = dados["public_key"] if isinstance(dados, dict) else dados
        (destino / f"{CHAVE}.v{versao}.pub").write_text(pub + "\n")
        print(f"chave pública v{versao} ok", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
