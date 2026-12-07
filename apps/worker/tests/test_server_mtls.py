"""T136 + T127 + T132 · O servidor mTLS, exercitado de ponta a ponta.

**mTLS de verdade**: um servidor TLS real, com `CERT_REQUIRED`, e clientes que
apresentam certificados de verdade. Nada de HTTP comum, mock ou porta
alternativa — substituir o canal provaria outra coisa e a chamaria pelo nome
errado.

O que se prova aqui:

* **T136** — só certificado da CA interna estabelece canal; os demais são
  encerrados no handshake, antes de qualquer rota.
* **T127** — claim inválida, expirada e de audiência errada são recusadas; e
  **o corpo ou a query alegando `org_id` ou permissão é IGNORADO**, que é a
  regra que a fronteira existe para tornar verdadeira.
* **T132** — identidade cuja claim não traz a ação é recusada **sem execução**.
"""

from __future__ import annotations

import http.client
import os
import ssl
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
import uvicorn

# Mesmo valor de `AUDIENCIA` em conftest.py. `tests/` não é pacote (ver
# pyproject.toml / mypy), então `from tests.conftest` quebra no CI.
AUDIENCIA = "netops-worker:teste"


@pytest.fixture(scope="module")
def servidor(pki: dict[str, Any], chaves_dir: Path) -> Iterator[int]:
    """Sobe o servidor real, com TLS mútuo obrigatório."""
    ca = str(pki["ca"])
    crt, key = (str(p) for p in pki["worker"])

    os.environ.update(
        {
            "WORKER_TLS_CA": ca,
            "WORKER_TLS_CERT": crt,
            "WORKER_TLS_KEY": key,
            "WORKER_CLAIM_KEYS_DIR": str(chaves_dir),
            "WORKER_CLAIM_AUDIENCE": AUDIENCIA,
        }
    )
    from netops_worker.server import app

    config = uvicorn.Config(
        app, host="127.0.0.1", port=0, log_level="error",
        ssl_keyfile=key, ssl_certfile=crt, ssl_ca_certs=ca,
        ssl_cert_reqs=ssl.CERT_REQUIRED,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(200):
        if server.started and server.servers:
            break
        time.sleep(0.05)
    assert server.started, "o servidor não subiu"
    porta = server.servers[0].sockets[0].getsockname()[1]
    yield porta
    server.should_exit = True
    thread.join(timeout=10)


def _cliente(porta: int, ca: Path, par: tuple[Path, Path] | None) -> http.client.HTTPSConnection:
    ctx = ssl.create_default_context(cafile=str(ca))
    ctx.check_hostname = False
    if par is not None:
        ctx.load_cert_chain(certfile=str(par[0]), keyfile=str(par[1]))
    return http.client.HTTPSConnection("127.0.0.1", porta, context=ctx, timeout=10)


def _get(
    porta: int,
    ca: Path,
    par: tuple[Path, Path] | None,
    caminho: str = "/healthz",
    cabecalhos: dict[str, str] | None = None,
) -> tuple[int, str]:
    conn = _cliente(porta, ca, par)
    try:
        conn.request("GET", caminho, headers=cabecalhos or {})
        r = conn.getresponse()
        return r.status, r.read().decode()
    finally:
        conn.close()


# ------------------------------------------------------------------ T136
def test_certificado_da_ca_interna_estabelece_canal(servidor: int, pki: dict[str, Any]) -> None:
    status, _ = _get(servidor, pki["ca"], pki["cliente"])
    assert status == 200


def test_sem_certificado_o_canal_e_encerrado(servidor: int, pki: dict[str, Any]) -> None:
    # A recusa acontece no HANDSHAKE, antes de qualquer rota. É onde deve
    # acontecer: um pedido que chega ao roteador já custou parsing.
    with pytest.raises((ssl.SSLError, ConnectionResetError, OSError)):
        _get(servidor, pki["ca"], None)


def test_certificado_de_outra_ca_e_recusado(servidor: int, pki: dict[str, Any]) -> None:
    with pytest.raises((ssl.SSLError, ConnectionResetError, OSError)):
        _get(servidor, pki["ca"], pki["outra_ca_cliente"])


def test_certificado_expirado_e_recusado(servidor: int, pki: dict[str, Any]) -> None:
    with pytest.raises((ssl.SSLError, ConnectionResetError, OSError)):
        _get(servidor, pki["ca"], pki["expirado"])


def test_healthz_nao_reporta_cofre_nem_banco(servidor: int, pki: dict[str, Any]) -> None:
    # Reportar dependência que não se tem seria estado inventado — e sugeriria
    # que o worker as tem e estão fora.
    _, corpo = _get(servidor, pki["ca"], pki["cliente"])
    assert "cofre" not in corpo and "vault" not in corpo.lower()
    assert "banco" not in corpo and "postgres" not in corpo.lower()
    assert '"tempo"' in corpo  # o estado de tempo É reportado (FR-034)


def test_healthz_reporta_estado_de_tempo_separado(servidor: int, pki: dict[str, Any]) -> None:
    _, corpo = _get(
        servidor, pki["ca"], pki["cliente"], cabecalhos={"x-request-time": str(time.time())}
    )
    assert '"sincronizado"' in corpo


# ------------------------------------------------------------------ T127
def test_claim_valida_autoriza(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    status, _ = _get(
        servidor, pki["ca"], pki["cliente"], "/v2/capabilities",
        {"x-service-claim": emitir_claim()},
    )
    assert status == 200


def test_sem_claim_e_401(servidor: int, pki: dict[str, Any]) -> None:
    # Canal autenticado não basta: a identidade vem da claim, não do certificado.
    status, corpo = _get(servidor, pki["ca"], pki["cliente"], "/v2/capabilities")
    assert status == 401
    assert "claim_ausente" in corpo


def test_assinatura_invalida_e_401(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    token = emitir_claim()
    cabecalho, corpo_b64, _ = token.split(".")
    status, corpo = _get(
        servidor, pki["ca"], pki["cliente"], "/v2/capabilities",
        {"x-service-claim": f"{cabecalho}.{corpo_b64}.YWR1bHRlcmFkYQ"},
    )
    assert status == 401
    assert "assinatura_invalida" in corpo


def test_claim_expirada_e_401(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    agora = int(time.time())
    status, corpo = _get(
        servidor, pki["ca"], pki["cliente"], "/v2/capabilities",
        {"x-service-claim": emitir_claim(iat=agora - 600, nbf=agora - 660, exp=agora - 500)},
    )
    assert status == 401
    assert "expirada" in corpo


def test_audiencia_de_outra_instalacao_e_401(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    status, corpo = _get(
        servidor, pki["ca"], pki["cliente"], "/v2/capabilities",
        {"x-service-claim": emitir_claim(aud="netops-worker:outra")},
    )
    assert status == 401
    assert "audiencia_incorreta" in corpo


def test_a_query_alegando_org_id_e_permissao_e_ignorada(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    """A regra que a fronteira existe para tornar verdadeira.

    O cliente alega outro escopo e outra ação na query. A claim traz apenas
    `preflight.run` e nenhum escopo. O servidor precisa decidir pela CLAIM —
    aceitar a alegação transformaria a fronteira autenticada em decorativa, e é
    o modo de falha que FR-020 e SR-005 proíbem.
    """
    caminho = (
        "/v2/capabilities"
        "?org_id=organizacao-alheia&actions=webhook.manage&role=admin_plataforma"
    )
    status, _ = _get(
        servidor, pki["ca"], pki["cliente"], caminho, {"x-service-claim": emitir_claim()},
    )
    # Passa porque a CLAIM autoriza — não porque a query pediu.
    assert status == 200

    # E com uma claim SEM a ação, a mesma query não compra a autorização.
    status_negado, corpo = _get(
        servidor, pki["ca"], pki["cliente"], caminho,
        {"x-service-claim": emitir_claim(actions=["audit.ingest"])},
    )
    assert status_negado == 403
    assert "acao_nao_autorizada" in corpo


# ------------------------------------------------------------------ T132
def test_claim_sem_a_acao_e_recusada_sem_execucao(
    servidor: int,
    pki: dict[str, Any],
    emitir_claim: Callable[..., str],
) -> None:
    # 403 e não 401: a credencial vale, mas não para isto. Confundir os dois
    # manda quem investiga para o lugar errado.
    status, corpo = _get(
        servidor, pki["ca"], pki["cliente"], "/v2/capabilities",
        {"x-service-claim": emitir_claim(actions=[])},
    )
    assert status == 403
    assert "acao_nao_autorizada" in corpo
    # Sem execução: a resposta não traz nada da superfície protegida.
    assert "ssh_key" not in corpo


def test_healthz_nao_exige_claim_mas_exige_certificado(servidor: int, pki: dict[str, Any]) -> None:
    # A sonda precisa funcionar para o painel enxergar o worker (FR-039), e
    # ainda assim não é superfície aberta: sem certificado, nem chega aqui.
    status, _ = _get(servidor, pki["ca"], pki["cliente"], "/healthz")
    assert status == 200
