"""T311 · Os sete estados contra um SERVIÇO real (SC-014, FR-029).

Injetar erro no código da verificação provaria o `if`. Aqui há um servidor HTTPS
de verdade, com certificado de verdade, e o worker o alcança pela rede — é o
comportamento diante de um serviço que está sendo verificado, não a lógica
interna do classificador (que `test_connector_classify.py` cobre à parte).

Os certificados são gerados na hora, com chave efêmera: nenhum material de PKI
real entra no repositório nem no processo de teste.
"""

from __future__ import annotations

import datetime as dt
import http.server
import socket
import ssl
import sys
import threading
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

# O simulado é copiado para `/app/simuladores` no estágio de teste da imagem
# (worker.Dockerfile). Fora dela, cai no caminho do repositório.
_SIMULADOS = Path("/app/simuladores")
if not _SIMULADOS.is_dir():
    _SIMULADOS = Path(__file__).resolve().parents[3] / "deploy/compose/tests/simuladores"
sys.path.insert(0, str(_SIMULADOS))
from servidor import TOKEN_ESPERADO, Simulado  # noqa: E402

from netops_worker.connectors.check import Resultado, verificar  # noqa: E402


def _emitir(tmp: Path, nome: str, validade_dias: int) -> tuple[Path, Path]:
    chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    agora = dt.datetime.now(dt.UTC)
    sujeito = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, nome)])
    cert = (
        x509.CertificateBuilder()
        .subject_name(sujeito)
        .issuer_name(sujeito)
        .public_key(chave.public_key())
        .serial_number(x509.random_serial_number())
        # Um certificado JÁ VENCIDO é o insumo do estado `erro_tls`, e ele
        # precisa ser vencido de verdade: adiantar o relógio do processo
        # provaria outra coisa.
        .not_valid_before(agora - dt.timedelta(days=abs(validade_dias) + 1))
        .not_valid_after(agora + dt.timedelta(days=validade_dias))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
        .sign(chave, hashes.SHA256())
    )
    crt = tmp / f"{nome}.crt"
    key = tmp / f"{nome}.key"
    crt.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key.write_bytes(
        chave.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    return crt, key


def _porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class Servidor:
    def __init__(self, crt: Path, key: Path) -> None:
        self.porta = _porta_livre()
        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", self.porta), Simulado)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(str(crt), str(key))
        self.httpd.socket = ctx.wrap_socket(self.httpd.socket, server_side=True)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self) -> Servidor:
        self.thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def url(self, caminho: str) -> str:
        return f"https://localhost:{self.porta}{caminho}"


@pytest.fixture(scope="module")
def pki(tmp_path_factory: pytest.TempPathFactory) -> dict[str, tuple[Path, Path]]:
    tmp = tmp_path_factory.mktemp("pki")
    return {"valido": _emitir(tmp, "localhost", 30), "vencido": _emitir(tmp, "vencido", -1)}


def _verificar(
    url: str, caminho: str, segredo: str, ca: Path | None, timeout_ms: int = 3000
) -> Resultado:
    """Chama a verificação com o caminho do simulado no lugar do de saúde."""
    import netops_worker.connectors.check as modulo

    original = dict(modulo.CAMINHO_DE_SAUDE)
    modulo.CAMINHO_DE_SAUDE["nautobot"] = caminho
    if ca is not None:
        import os

        os.environ["SSL_CERT_FILE"] = str(ca)
    try:
        return verificar("nautobot", url, segredo, timeout_ms)
    finally:
        modulo.CAMINHO_DE_SAUDE.clear()
        modulo.CAMINHO_DE_SAUDE.update(original)


@pytest.fixture(scope="module")
def servidor(pki):  # type: ignore[no-untyped-def]
    crt, key = pki["valido"]
    with Servidor(crt, key) as s:
        yield s, crt


def test_disponivel(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/ok", TOKEN_ESPERADO, ca)
    assert r.estado == "disponivel"
    assert r.erro_sanitizado is None
    assert r.duracao_ms >= 0


def test_falha_autenticacao_e_o_corpo_nao_escapa(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/401", "token-errado", ca)
    assert r.estado == "falha_autenticacao"
    assert r.erro_sanitizado is not None
    # O simulado devolve o cabeçalho de autorização e um caminho de arquivo no
    # corpo, de propósito. Nada disso pode atravessar (SR-016).
    for vazamento in ("token-errado", "Token", "/opt/nautobot", "settings.py"):
        assert vazamento not in r.erro_sanitizado


def test_autorizacao_insuficiente(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/403", TOKEN_ESPERADO, ca)
    # Distinto de falha de autenticação: a credencial VALE, e rotacioná-la não
    # resolveria nada.
    assert r.estado == "autorizacao_insuficiente"


def test_resposta_invalida_com_servico_de_pe(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/lixo", TOKEN_ESPERADO, ca)
    assert r.estado == "resposta_invalida"


def test_versao_incompativel_traz_a_versao(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/antigo", TOKEN_ESPERADO, ca)
    assert r.estado == "resposta_invalida"
    assert r.erro_sanitizado is not None and "0.9.1" in r.erro_sanitizado


def test_tempo_limite(servidor) -> None:  # type: ignore[no-untyped-def]
    s, ca = servidor
    r = _verificar(f"https://localhost:{s.porta}", "/lento", TOKEN_ESPERADO, ca, timeout_ms=800)
    assert r.estado == "tempo_limite"


def test_indisponivel_sem_ninguem_atendendo() -> None:
    porta = _porta_livre()  # ninguém escuta aqui
    r = _verificar(f"https://localhost:{porta}", "/ok", TOKEN_ESPERADO, None, timeout_ms=1500)
    assert r.estado == "indisponivel"


def test_erro_tls_com_certificado_vencido_de_verdade(pki) -> None:  # type: ignore[no-untyped-def]
    crt, key = pki["vencido"]
    with Servidor(crt, key) as s:
        r = _verificar(f"https://localhost:{s.porta}", "/ok", TOKEN_ESPERADO, crt, timeout_ms=3000)
    # O serviço ATENDEU. Classificá-lo como indisponível mandaria o operador
    # olhar um serviço que está de pé (FR-029, ADR-0017).
    assert r.estado == "erro_tls"
    assert r.erro_sanitizado is not None
    assert "indisponibilidade" in r.erro_sanitizado.lower()
