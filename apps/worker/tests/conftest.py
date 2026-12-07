"""Suporte comum: PKI efêmera e claims assinadas, geradas em execução.

Nada de material criptográfico em fixture de arquivo. Certificado em
repositório expira calado e quebra a suíte por uma data; chave em repositório é
segredo versionado. Tudo aqui nasce e morre com o teste.
"""

from __future__ import annotations

import base64
import datetime as dt
import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
from cryptography.x509.oid import NameOID

AUDIENCIA = "netops-worker:teste"


def _b64url(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).decode().rstrip("=")


@pytest.fixture(scope="session")
def chave_claim() -> ed25519.Ed25519PrivateKey:
    """Chave de assinatura da claim. No produto ela vive no Transit e não sai
    do cofre; aqui a suíte a gera para poder assinar o que vai testar."""
    return ed25519.Ed25519PrivateKey.generate()


@pytest.fixture(scope="session")
def chaves_dir(
    tmp_path_factory: pytest.TempPathFactory, chave_claim: ed25519.Ed25519PrivateKey
) -> Path:
    """Diretório com a chave PÚBLICA, como o worker o monta em produção."""
    destino: Path = tmp_path_factory.mktemp("claim-keys")
    pub = chave_claim.public_key().public_bytes(
        encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw
    )
    (destino / "netops-claim.v1.pub").write_text(base64.b64encode(pub).decode() + "\n")
    return destino


@pytest.fixture
def emitir_claim(chave_claim: ed25519.Ed25519PrivateKey) -> Callable[..., str]:
    """Emite uma claim como a aplicação emitiria, com os mesmos campos."""

    def _emitir(**sobrescreve: Any) -> str:
        agora = int(time.time())
        cabecalho = {"alg": "EdDSA", "typ": "JWT", "kid": "netops-claim:v1"}
        cabecalho.update(sobrescreve.pop("cabecalho", {}))
        corpo = {
            "iss": "netops-web",
            "aud": AUDIENCIA,
            "sub": "worker-1",
            "actions": ["preflight.run"],
            "correlation_id": "c-1",
            "jti": f"j-{agora}",
            "iat": agora,
            "nbf": agora - 60,
            "exp": agora + 30,
        }
        corpo.update(sobrescreve)
        cab = _b64url(json.dumps(cabecalho).encode())
        assinado = f"{cab}.{_b64url(json.dumps(corpo).encode())}"
        return f"{assinado}.{_b64url(chave_claim.sign(assinado.encode()))}"

    return _emitir


def _emitir_par(
    ca_key: rsa.RSAPrivateKey,
    ca_cert: x509.Certificate,
    cn: str,
    inicio_dias: int = -1,
    fim_dias: int = 1,
) -> tuple[rsa.RSAPrivateKey, x509.Certificate]:
    """Emite um par cliente/servidor com validade explícita.

    `inicio_dias` e `fim_dias` são deslocamentos a partir de agora, e o fim
    precisa vir DEPOIS do início — um certificado com `not_valid_after` anterior
    ao `not_valid_before` nem chega a ser emitido, e o erro da biblioteca não
    diz que foi isso.
    """
    agora = dt.datetime.now(dt.UTC)
    inicio = agora + dt.timedelta(days=inicio_dias)
    fim = agora + dt.timedelta(days=fim_dias)
    assert fim > inicio, "validade invertida: o fim precisa vir depois do início"

    chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    nome = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
    cert = (
        x509.CertificateBuilder()
        .subject_name(nome)
        .issuer_name(ca_cert.subject)
        .public_key(chave.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(inicio)
        .not_valid_after(fim)
        .sign(ca_key, hashes.SHA256())
    )
    return chave, cert


@pytest.fixture(scope="session")
def pki(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """CA interna, certificado do worker, cliente válido, cliente EXPIRADO e
    cliente de OUTRA CA — os quatro casos que T131 precisa distinguir."""
    destino: Path = tmp_path_factory.mktemp("pki")

    def escrever(
        nome: str, chave: rsa.RSAPrivateKey, cert: x509.Certificate
    ) -> tuple[Path, Path]:
        p_key = destino / f"{nome}.key"
        p_crt = destino / f"{nome}.crt"
        p_key.write_bytes(
            chave.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
        p_crt.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        return p_key, p_crt

    def nova_ca(cn: str) -> tuple[rsa.RSAPrivateKey, x509.Certificate]:
        chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        nome = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
        agora = dt.datetime.now(dt.UTC)
        cert = (
            x509.CertificateBuilder()
            .subject_name(nome)
            .issuer_name(nome)
            .public_key(chave.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(agora - dt.timedelta(days=1))
            .not_valid_after(agora + dt.timedelta(days=30))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .sign(chave, hashes.SHA256())
        )
        return chave, cert

    ca_key, ca_cert = nova_ca("NetOps CA de Teste")
    outra_key, outra_cert = nova_ca("CA Estranha")

    _, ca_crt = escrever("ca", ca_key, ca_cert)
    _, outra_ca_crt = escrever("outra-ca", outra_key, outra_cert)
    w_key, w_crt = escrever("worker", *_emitir_par(ca_key, ca_cert, "worker"))
    c_key, c_crt = escrever("cliente", *_emitir_par(ca_key, ca_cert, "web"))
    # Expirado: emitido há 10 dias, válido por 1 — venceu há 9.
    e_key, e_crt = escrever(
        "expirado", *_emitir_par(ca_key, ca_cert, "web", inicio_dias=-10, fim_dias=-9)
    )
    o_key, o_crt = escrever("outro", *_emitir_par(outra_key, outra_cert, "web"))

    return {
        "ca": ca_crt, "outra_ca": outra_ca_crt,
        "worker": (w_crt, w_key),
        "cliente": (c_crt, c_key),
        "expirado": (e_crt, e_key),
        "outra_ca_cliente": (o_crt, o_key),
    }
