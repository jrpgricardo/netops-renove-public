"""T122 · Validação da claim interna assinada (FR-033, ADR-0010).

O worker valida **assinatura, expiração e audiência** antes de qualquer
trabalho, e nada além disso: ele não conhece ``service_identity``, não conhece
organização e não deduz permissão. A verificação da identidade aconteceu na
aplicação (T120), que assinou o resultado com uma chave que **não sai do
cofre** — o worker confere com a chave PÚBLICA, montada como arquivo somente
leitura, porque ele não alcança o cofre.

A regra que esta divisão existe para tornar verdadeira: **o worker nunca confia
em ``org_id`` ou permissão que chegue solto no corpo da requisição.** Um corpo
pode alegar qualquer coisa; a claim assinada é a única fonte de escopo e
autorização deste lado. Aceitar o corpo transformaria a fronteira autenticada em
fronteira decorativa.
"""

from __future__ import annotations

import base64
import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Final

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

#: Único algoritmo aceito. Conferido ANTES de tudo: aceitar o ``alg`` que o
#: token declara é o modo de falha clássico do JWT — ``alg: none`` dispensa a
#: assinatura, e trocar para HMAC transforma a chave pública em segredo
#: compartilhado. Aqui o algoritmo é imposto, não lido.
ALG_ACEITO: Final = "EdDSA"

#: ±60 s (ADR-0012). Com NTP como pré-requisito de instalação, é a margem que
#: absorve deriva normal sem transformar relógio errado em janela aberta.
TOLERANCIA_RELOGIO_S: Final = 60


class ClaimInvalidaError(Exception):
    """Recusa classificada. O motivo importa: confundir 'expirada' com
    'assinatura inválida' manda quem investiga para o lugar errado — a primeira
    é relógio ou latência, a segunda é chave ou adulteração."""

    def __init__(self, motivo: str, detalhe: str = "") -> None:
        super().__init__(motivo)
        self.motivo = motivo
        self.detalhe = detalhe


@dataclass(frozen=True)
class Escopo:
    org_id: str
    environment_id: str


@dataclass(frozen=True)
class ClaimVerificada:
    """O que o worker passa a saber depois de validar. Nada além disto."""

    identidade: str
    acoes: tuple[str, ...]
    #: ``None`` significa escopo de SISTEMA — nunca "qualquer escopo".
    escopo: Escopo | None
    correlation_id: str
    jti: str
    device_id: str | None = None
    credential_version: int | None = None


def _b64url_decode(parte: str) -> bytes:
    return base64.urlsafe_b64decode(parte + "=" * (-len(parte) % 4))


def carregar_chaves_publicas(diretorio: Path) -> dict[str, Ed25519PublicKey]:
    """Lê as chaves públicas montadas, uma por versão: ``netops-claim.v3.pub``.

    Chave pública não é segredo, e é por isso que ela pode ser um arquivo no
    contêiner. Mais de uma versão convive de propósito: durante a rotação, um
    token assinado com a versão anterior ainda precisa validar por alguns
    segundos — o TTL é de 30 s, então a janela é curta, mas existe.
    """
    chaves: dict[str, Ed25519PublicKey] = {}
    for arquivo in sorted(diretorio.glob("*.pub")):
        kid = arquivo.name.removesuffix(".pub").replace(".", ":")
        material = base64.b64decode(arquivo.read_text().strip())
        chaves[kid] = Ed25519PublicKey.from_public_bytes(material)
    return chaves


def validar_claim(
    token: str,
    chaves_publicas: dict[str, Ed25519PublicKey],
    audiencia_esperada: str,
    agora: float | None = None,
) -> ClaimVerificada:
    """Valida e devolve o conteúdo. Levanta :class:`ClaimInvalidaError` na recusa.

    A ordem é deliberada: forma, algoritmo e assinatura vêm antes de qualquer
    leitura do conteúdo. Ler ``exp`` de um token não verificado seria decidir
    com base no que o remetente escreveu.
    """
    agora = time.time() if agora is None else agora

    partes = token.split(".")
    if len(partes) != 3:
        raise ClaimInvalidaError("formato_invalido", "esperado header.payload.signature")

    cabecalho_b64, corpo_b64, assinatura_b64 = partes

    try:
        cabecalho = json.loads(_b64url_decode(cabecalho_b64))
    except Exception as e:  # noqa: BLE001 - qualquer forma inválida é recusa
        raise ClaimInvalidaError(
            "formato_invalido", f"cabeçalho ilegível: {type(e).__name__}"
        ) from e

    # 1. Algoritmo IMPOSTO, nunca aceito do token.
    if cabecalho.get("alg") != ALG_ACEITO:
        raise ClaimInvalidaError("algoritmo_nao_aceito", f"esperado {ALG_ACEITO}")

    # 2. Chave conhecida. `kid` desconhecido é recusa, não tentativa com todas:
    #    testar cada chave transformaria rotação mal feita em sucesso silencioso.
    kid = cabecalho.get("kid")
    if not isinstance(kid, str) or kid not in chaves_publicas:
        raise ClaimInvalidaError("chave_desconhecida", "kid ausente ou não montado")

    # 3. Assinatura, sobre exatamente o material que a aplicação assinou.
    assinado = f"{cabecalho_b64}.{corpo_b64}".encode()
    try:
        chaves_publicas[kid].verify(_b64url_decode(assinatura_b64), assinado)
    except (InvalidSignature, ValueError) as e:
        raise ClaimInvalidaError("assinatura_invalida") from e

    # Só a partir daqui o conteúdo é confiável.
    try:
        corpo = json.loads(_b64url_decode(corpo_b64))
    except Exception as e:  # noqa: BLE001 - qualquer forma inválida é recusa
        raise ClaimInvalidaError("formato_invalido", f"corpo ilegível: {type(e).__name__}") from e

    # 4. Audiência específica da instalação: claim de um laboratório não vale
    #    aqui, ainda que assinada por uma chave legítima daquele ambiente.
    if corpo.get("aud") != audiencia_esperada:
        raise ClaimInvalidaError("audiencia_incorreta")

    # 5. Janela temporal, com tolerância nos dois sentidos.
    exp, nbf = corpo.get("exp"), corpo.get("nbf")
    if not isinstance(exp, int) or not isinstance(nbf, int):
        raise ClaimInvalidaError("formato_invalido", "exp ou nbf ausente")
    if agora > exp + TOLERANCIA_RELOGIO_S:
        raise ClaimInvalidaError("expirada")
    if agora < nbf - TOLERANCIA_RELOGIO_S:
        raise ClaimInvalidaError("ainda_nao_valida")

    acoes = corpo.get("actions")
    if not isinstance(acoes, list) or not all(isinstance(a, str) for a in acoes):
        raise ClaimInvalidaError("formato_invalido", "actions ausente ou malformado")

    for campo in ("sub", "correlation_id", "jti"):
        if not isinstance(corpo.get(campo), str) or not corpo[campo]:
            raise ClaimInvalidaError("formato_invalido", f"{campo} ausente")

    device_id = corpo.get("device_id")
    if device_id is not None and not isinstance(device_id, str):
        raise ClaimInvalidaError("formato_invalido", "device_id malformado")

    cred_ver = corpo.get("credential_version")
    if cred_ver is not None and not isinstance(cred_ver, int):
        raise ClaimInvalidaError("formato_invalido", "credential_version malformado")

    # 6. Escopo: AUSENTE significa sistema, nunca curinga. Meio escopo não
    #    existe — org sem ambiente seria um par incompleto, e o worker não tem
    #    como completá-lo.
    escopo_bruto = corpo.get("scope")
    escopo: Escopo | None = None
    if escopo_bruto is not None:
        if (
            not isinstance(escopo_bruto, dict)
            or not isinstance(escopo_bruto.get("org_id"), str)
            or not isinstance(escopo_bruto.get("environment_id"), str)
        ):
            raise ClaimInvalidaError("formato_invalido", "scope malformado")
        escopo = Escopo(escopo_bruto["org_id"], escopo_bruto["environment_id"])

    return ClaimVerificada(
        identidade=corpo["sub"],
        acoes=tuple(acoes),
        escopo=escopo,
        correlation_id=corpo["correlation_id"],
        jti=corpo["jti"],
        device_id=device_id if isinstance(device_id, str) else None,
        credential_version=cred_ver if isinstance(cred_ver, int) else None,
    )


def autoriza(claim: ClaimVerificada, acao: str) -> bool:
    """Mínimo privilégio: reconhecer a identidade não é autorizá-la a tudo."""
    return acao in claim.acoes
