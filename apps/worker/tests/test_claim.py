"""T122 · Validação da claim no worker (FR-033, ADR-0010).

O worker valida assinatura, expiração e audiência — e nada além. O que este
arquivo prova, além do caminho feliz, são as recusas: **assinatura inválida,
expirada, audiência errada**, e a regra que a divisão existe para tornar
verdadeira — *o corpo não é fonte de escopo nem de permissão*.
"""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path
from typing import Any

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

from netops_worker.identity.claim import (
    TOLERANCIA_RELOGIO_S,
    ClaimInvalidaError,
    autoriza,
    carregar_chaves_publicas,
    validar_claim,
)

AUD = "netops-worker:inst-a"


def b64url(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).decode().rstrip("=")


@pytest.fixture
def chave() -> Ed25519PrivateKey:
    # Gerada em execução, nunca em fixture de arquivo: material criptográfico
    # em repositório expira calado e quebra a suíte por uma data.
    return Ed25519PrivateKey.generate()


@pytest.fixture
def chaves_publicas(chave: Ed25519PrivateKey) -> dict[str, Ed25519PublicKey]:
    from cryptography.hazmat.primitives import serialization

    pub = chave.public_key().public_bytes(
        encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw
    )
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    return {"netops-claim:v1": Ed25519PublicKey.from_public_bytes(pub)}


def montar(chave: Ed25519PrivateKey, **sobrescreve: Any) -> str:
    agora = int(time.time())
    cabecalho = {"alg": "EdDSA", "typ": "JWT", "kid": "netops-claim:v1"}
    cabecalho.update(sobrescreve.pop("cabecalho", {}))
    corpo = {
        "iss": "netops-web",
        "aud": AUD,
        "sub": "worker-1",
        "actions": ["preflight.run"],
        "correlation_id": "c-1",
        "jti": "j-1",
        "iat": agora,
        "nbf": agora - TOLERANCIA_RELOGIO_S,
        "exp": agora + 30,
    }
    corpo.update(sobrescreve)
    assinado = f"{b64url(json.dumps(cabecalho).encode())}.{b64url(json.dumps(corpo).encode())}"
    return f"{assinado}.{b64url(chave.sign(assinado.encode()))}"


def test_claim_valida_passa(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    c = validar_claim(montar(chave), chaves_publicas, AUD)
    assert c.identidade == "worker-1"
    assert c.acoes == ("preflight.run",)
    # Ausência de `scope` significa escopo de SISTEMA.
    assert c.escopo is None


def test_escopo_presente_e_lido(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    c = validar_claim(
        montar(chave, scope={"org_id": "o-1", "environment_id": "e-1"}), chaves_publicas, AUD
    )
    assert c.escopo is not None
    assert c.escopo.org_id == "o-1"


def test_assinatura_invalida_recusada(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    token = montar(chave)
    cabecalho, corpo, _ = token.split(".")
    outra = Ed25519PrivateKey.generate()
    forjada = b64url(outra.sign(f"{cabecalho}.{corpo}".encode()))
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(f"{cabecalho}.{corpo}.{forjada}", chaves_publicas, AUD)
    assert e.value.motivo == "assinatura_invalida"


def test_corpo_adulterado_recusado(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # Trocar o escopo depois de assinado é exatamente o ataque que a assinatura
    # existe para impedir.
    cabecalho, corpo, assinatura = montar(chave).split(".")
    adulterado = json.loads(base64.urlsafe_b64decode(corpo + "=="))
    adulterado["scope"] = {"org_id": "outra-org", "environment_id": "outro-env"}
    novo = b64url(json.dumps(adulterado).encode())
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(f"{cabecalho}.{novo}.{assinatura}", chaves_publicas, AUD)
    assert e.value.motivo == "assinatura_invalida"


def test_expirada_recusada(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    agora = int(time.time())
    token = montar(chave, iat=agora - 300, nbf=agora - 360, exp=agora - 200)
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(token, chaves_publicas, AUD)
    assert e.value.motivo == "expirada"


def test_expirada_dentro_da_tolerancia_ainda_passa(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # ±60 s absorve deriva normal de relógio; NTP é pré-requisito de instalação.
    agora = int(time.time())
    token = montar(chave, iat=agora - 40, nbf=agora - 100, exp=agora - 10)
    assert validar_claim(token, chaves_publicas, AUD).identidade == "worker-1"


def test_ainda_nao_valida_recusada(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    agora = int(time.time())
    token = montar(chave, iat=agora + 600, nbf=agora + 600, exp=agora + 630)
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(token, chaves_publicas, AUD)
    assert e.value.motivo == "ainda_nao_valida"


def test_audiencia_de_outra_instalacao_recusada(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # Assinada por chave legítima, mas de outro ambiente.
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(montar(chave, aud="netops-worker:outra"), chaves_publicas, AUD)
    assert e.value.motivo == "audiencia_incorreta"


@pytest.mark.parametrize("alg", ["none", "HS256", "RS256"])
def test_algoritmo_trocado_recusado(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
    alg: str,
) -> None:
    # O modo de falha clássico do JWT: `alg: none` dispensa a assinatura, e HMAC
    # transformaria a chave pública em segredo compartilhado. O algoritmo é
    # IMPOSTO, nunca lido do token.
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(montar(chave, cabecalho={"alg": alg}), chaves_publicas, AUD)
    assert e.value.motivo == "algoritmo_nao_aceito"


def test_kid_desconhecido_recusado(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # Não se tenta com todas as chaves: isso transformaria rotação mal feita em
    # sucesso silencioso.
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(montar(chave, cabecalho={"kid": "netops-claim:v99"}), chaves_publicas, AUD)
    assert e.value.motivo == "chave_desconhecida"


@pytest.mark.parametrize(
    "campo,valor",
    [("sub", ""), ("correlation_id", ""), ("jti", ""), ("actions", "nao-e-lista")],
)
def test_campos_obrigatorios(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
    campo: str,
    valor: object,
) -> None:
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(montar(chave, **{campo: valor}), chaves_publicas, AUD)
    assert e.value.motivo == "formato_invalido"


def test_scope_malformado_recusado(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # Meio escopo não existe: org sem ambiente é par incompleto, e o worker não
    # tem como completá-lo.
    with pytest.raises(ClaimInvalidaError) as e:
        validar_claim(montar(chave, scope={"org_id": "o-1"}), chaves_publicas, AUD)
    assert e.value.motivo == "formato_invalido"


@pytest.mark.parametrize("token", ["", "a.b", "a.b.c.d", "nao-e-jwt"])
def test_formato_invalido_recusado(
    chaves_publicas: dict[str, Ed25519PublicKey],
    token: str,
) -> None:
    with pytest.raises(ClaimInvalidaError):
        validar_claim(token, chaves_publicas, AUD)


def test_autoriza_por_acao(
    chave: Ed25519PrivateKey,
    chaves_publicas: dict[str, Ed25519PublicKey],
) -> None:
    # Mínimo privilégio: reconhecer a identidade não é autorizá-la a tudo.
    c = validar_claim(montar(chave), chaves_publicas, AUD)
    assert autoriza(c, "preflight.run")
    assert not autoriza(c, "audit.ingest")


def test_carrega_chaves_publicas_montadas(tmp_path: Path, chave: Ed25519PrivateKey) -> None:
    from cryptography.hazmat.primitives import serialization

    pub = chave.public_key().public_bytes(
        encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw
    )
    (tmp_path / "netops-claim.v1.pub").write_text(base64.b64encode(pub).decode() + "\n")
    (tmp_path / "netops-claim.v2.pub").write_text(base64.b64encode(pub).decode() + "\n")
    chaves = carregar_chaves_publicas(tmp_path)
    # Duas versões convivem de propósito: durante a rotação, um token assinado
    # com a anterior ainda precisa validar por alguns segundos.
    assert set(chaves) == {"netops-claim:v1", "netops-claim:v2"}


def test_o_worker_nao_assina_nada() -> None:
    """A ausência é a propriedade: o worker verifica, jamais assina."""
    import netops_worker.identity.claim as modulo

    fonte = __import__("inspect").getsource(modulo)
    for proibido in ("private_key", "sign(", "Ed25519PrivateKey", "BAO_TOKEN", "transit"):
        assert proibido not in fonte, f"o worker não pode conter {proibido}"
