"""Assina uma claim interna pelo Transit do OpenBao (B-011).

A claim é montada e assinada EXATAMENTE como `apps/web/lib/identity/claim.ts` a
monta: `alg=EdDSA`, `kid=netops-claim:v<versão>`, `nbf` recuado pela tolerância
de relógio, `exp` de 30 s. Assinar de outro jeito provaria outro token.

A chave privada NÃO sai do cofre: o Transit recebe os bytes e devolve a
assinatura. Este script tem o token do cofre porque roda do lado da rede de
dados — o worker não tem, não alcança o cofre e continua sem alcançar.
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
    with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 - endereço interno fixo
        return json.loads(r.read())


def main() -> int:
    chave = os.environ.get("BAO_CLAIM_KEY", "netops-claim")
    audiencia = sys.argv[1]
    acoes = json.loads(sys.argv[2])
    # Escopo OPCIONAL, como terceiro argumento, NO FORMATO DO FIO:
    # `{"org_id": "...", "environment_id": "..."}` — o que `probe-v2.yaml`
    # declara e o que `claim.ts` emite depois de converter do tipo interno.
    #
    # Existe desde o 1B: a verificação de conector é operação de TENANT, e o
    # escopo tem de vir na claim ASSINADA. Aceitá-lo no corpo devolveria ao
    # cliente o poder de escolher de quem é o conector (FR-020, SR-005) — e é
    # justamente a recusa disso que o caso de escopo ausente prova.
    escopo = json.loads(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] not in ("", "-") else None

    versao = int(api(f"transit/keys/{chave}")["data"]["latest_version"])
    agora = int(time.time())

    cabecalho = {"alg": "EdDSA", "typ": "JWT", "kid": f"netops-claim:v{versao}"}
    corpo = {
        "iss": "netops-web",
        "aud": audiencia,
        "sub": "worker-1",
        "actions": acoes,
        # `scope` só entra quando existe: emitir `scope: null` faria o worker ter
        # de distinguir nulo de ausente, e a diferença não deve existir.
        **({"scope": escopo} if escopo else {}),
        "correlation_id": "c-e2e",
        "jti": f"e2e-{agora}",
        "iat": agora,
        "nbf": agora - 60,
        "exp": agora + 30,
    }
    assinado = f"{b64url(json.dumps(cabecalho).encode())}.{b64url(json.dumps(corpo).encode())}"

    resposta = api(
        f"transit/sign/{chave}",
        {"input": base64.b64encode(assinado.encode()).decode()},
    )
    bruta = resposta["data"]["signature"]          # vault:v<n>:<base64 padrão>
    assinatura = base64.b64decode(bruta.split(":", 2)[2])

    print(f"{assinado}.{b64url(assinatura)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
