"""Cliente mTLS de teste (B-011). Roda DENTRO da rede do Compose.

Existe para que os casos ponta a ponta usem TLS de verdade: certificado de
cliente apresentado no handshake, cadeia verificada dos dois lados, e o
resultado — inclusive a FALHA de handshake — reportado de forma que o script
consiga distinguir "recusado no TLS" de "recusado pela rota". A diferença é o
ponto de metade dos casos: um teste que só olha o corpo da resposta não sabe
dizer se a fronteira barrou no canal ou depois dele.

Saída: uma linha `RESULTADO <status|TLS_RECUSADO|ERRO> <corpo em uma linha>`.
"""

from __future__ import annotations

import json
import ssl
import sys
from pathlib import Path

import httpx


def contexto(ca: str, par: tuple[str, str] | None) -> ssl.SSLContext:
    ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH, cafile=ca)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    if par is not None:
        ctx.load_cert_chain(certfile=par[0], keyfile=par[1])
    return ctx


def main() -> int:
    metodo = sys.argv[1]
    url = sys.argv[2]
    ca = sys.argv[3]
    # "-" significa SEM certificado de cliente: o caso em que o handshake tem de
    # ser recusado antes de qualquer rota.
    par = None if sys.argv[4] == "-" else (sys.argv[4], sys.argv[5])
    corpo = json.loads(sys.argv[6]) if len(sys.argv) > 6 and sys.argv[6] not in ("", "-") else None
    cabecalhos = json.loads(sys.argv[7]) if len(sys.argv) > 7 and sys.argv[7] != "-" else {}

    try:
        with httpx.Client(verify=contexto(ca, par), timeout=15.0) as c:
            r = c.request(metodo, url, json=corpo, headers=cabecalhos)
    except (ssl.SSLError, httpx.TransportError) as e:
        # `TransportError` e não só `ConnectError`: a recusa no handshake chega
        # ao cliente de formas diferentes conforme o momento em que o servidor
        # desiste — `ConnectError`, `ReadError` (alerta TLS 1.3
        # `certificate required`) ou `RemoteProtocolError` (conexão encerrada
        # sem resposta). São o MESMO fato, e distinguir só o primeiro faria o
        # teste chamar de "erro inesperado" a recusa que ele queria provar.
        print(f"RESULTADO TLS_RECUSADO {type(e).__name__}: {str(e)[:200]}")
        return 0
    except Exception as e:  # noqa: BLE001 - qualquer outra falha é resultado, não exceção
        print(f"RESULTADO ERRO {type(e).__name__}: {str(e)[:200]}")
        return 0

    print(f"RESULTADO {r.status_code} {r.text[:400]}".replace("\n", " "))
    return 0


if __name__ == "__main__":
    sys.exit(main())
