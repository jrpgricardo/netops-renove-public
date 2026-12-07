"""Leitura somente-GET de status, versões e diff mascarado no Oxidized.

Contrato pinado em specs/0051-oxidized-leitura-backup/spec.md, a partir de
oxidized 2cac3f74 e oxidized-web 98cc07bb. Este módulo não altera a verificação
de saúde: `/nodes.json` oficial é uma lista de nós, e o classificador de saúde
espera um objeto com `version`.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from netops_worker.connectors.check import contexto_tls_estrito

_OID = re.compile(r"^[0-9a-fA-F]{7,64}$")
_NOME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_GRUPO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$")
_STATUS = re.compile(r"^[A-Za-z0-9_:-]{1,32}$")
_VALOR_SENSIVEL = re.compile(
    r"(?i)(\b(?:password|passwd|secret|community|passphrase|token|private-key|private_key)\b"
    r"\s*[:=]?\s*)(\S+)"
)
_PALAVRA_SENSIVEL = re.compile(r"(?i)\b(password|passwd|secret|community|token|private)\b")
_RESIDUO = re.compile(r"[A-Za-z0-9$+/]{8,}")
_PEM = re.compile(
    r"(?is)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----"
)
_ERROS_TEXTO = frozenset({"node not found", "version not found"})
_LINHA_OMITIDA = "[linha sensível omitida]"
_BLOCO_OMITIDO = "[bloco privado omitido]"
_MARCADORES_OMISSAO = frozenset({_LINHA_OMITIDA, _BLOCO_OMITIDO})


@dataclass
class VersaoPublica:
    oid: str
    date: str | None


@dataclass
class ResultadoLeitura:
    estado: str
    status: str | None = None
    time: str | None = None
    history: str = "indisponivel"
    versions: list[VersaoPublica] = field(default_factory=list)
    added: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)
    masking_incomplete: bool = False
    erro_sanitizado: str | None = None


def mascarar(texto: str) -> tuple[str, bool]:
    """Mascara formatos conhecidos. Linha sensível fora desses formatos é omitida.

    Coberto: atribuição `password|passwd|secret|community|passphrase|token|
    private-key|private_key` e bloco PEM de chave privada. Não é mascaramento
    universal. `incompleto` fica verdadeiro quando uma linha foi omitida por
    não caber nesses formatos.
    """
    incompleto = False
    sem_pem, trocas_pem = _PEM.subn(_BLOCO_OMITIDO, texto)
    if trocas_pem:
        incompleto = True
    saida: list[str] = []
    for linha in sem_pem.splitlines():
        mascarada = _VALOR_SENSIVEL.sub(r"\1***", linha)
        resto = _PALAVRA_SENSIVEL.sub("", mascarada).replace("***", "")
        if _PALAVRA_SENSIVEL.search(linha) and _RESIDUO.search(resto):
            saida.append(_LINHA_OMITIDA)
            incompleto = True
            continue
        saida.append(mascarada)
    return "\n".join(saida), incompleto


def comparar_mascarado(antes: str, depois: str) -> tuple[list[str], list[str], bool]:
    """Diff de linhas depois do mascaramento. O texto bruto não volta."""
    texto_antes, falha_antes = mascarar(antes)
    texto_depois, falha_depois = mascarar(depois)
    inclusoes: list[str] = []
    remocoes: list[str] = []
    for linha in difflib.ndiff(texto_antes.splitlines(), texto_depois.splitlines()):
        if linha.startswith("+ "):
            inclusoes.append(linha[2:])
        elif linha.startswith("- "):
            remocoes.append(linha[2:])
    # Marcador de omissão não é inclusão nem remoção de configuração.
    inclusoes = [linha for linha in inclusoes if linha not in _MARCADORES_OMISSAO]
    remocoes = [linha for linha in remocoes if linha not in _MARCADORES_OMISSAO]
    return inclusoes[:200], remocoes[:200], falha_antes or falha_depois


def _identidade_valida(nome: str, grupo: str | None) -> bool:
    if not _NOME.match(nome) or ".." in nome:
        return False
    if grupo is None or grupo == "":
        return True
    return _GRUPO.match(grupo) is not None and ".." not in grupo and not grupo.startswith("/")


def _grupo_do_no(no: dict[str, Any]) -> str | None:
    grupo = no.get("group")
    if not isinstance(grupo, str) or grupo in ("", "default"):
        return None
    return grupo


def _status_publico(valor: object) -> str | None:
    if isinstance(valor, str) and _STATUS.match(valor):
        return valor
    return None


def _instante_publico(valor: object) -> str | None:
    if isinstance(valor, str) and valor not in ("", "never") and len(valor) <= 64:
        return valor
    return None


def _texto_json(corpo: object) -> str | None:
    if isinstance(corpo, str):
        return corpo
    if isinstance(corpo, list) and all(isinstance(item, str) for item in corpo):
        if any(item.endswith("\n") for item in corpo):
            return "".join(corpo)
        return "\n".join(corpo)
    return None


def _versoes(corpo: object) -> tuple[str, list[VersaoPublica]]:
    if not isinstance(corpo, list) or any(isinstance(item, str) for item in corpo):
        return "indisponivel", []
    versoes: list[VersaoPublica] = []
    for item in corpo:
        if not isinstance(item, dict):
            return "indisponivel", []
        oid = item.get("oid")
        if not isinstance(oid, str) or not _OID.match(oid):
            continue
        data = item.get("date")
        instante = data if isinstance(data, str) and len(data) <= 64 else None
        versoes.append(VersaoPublica(oid=oid.lower(), date=instante))
    return "disponivel", versoes[:50]


def _consultar(
    cliente: httpx.Client,
    url: str,
    segredo: str,
    params: dict[str, str] | None = None,
) -> tuple[int, object | None]:
    resposta = cliente.get(
        url,
        headers={"authorization": f"Bearer {segredo}"},
        params=params,
    )
    try:
        corpo: object | None = resposta.json()
    except ValueError:
        corpo = None
    return resposta.status_code, corpo


def _linhas_mascaradas(texto: str) -> tuple[list[str], bool]:
    mascarado, incompleto = mascarar(texto)
    linhas = [
        linha
        for linha in mascarado.splitlines()
        if linha not in _MARCADORES_OMISSAO
    ]
    return linhas[:500], incompleto


def ler_backup(
    base_url: str,
    segredo: str,
    node_name: str,
    node_group: str | None,
    timeout_ms: int = 5_000,
    oid_a: str | None = None,
    oid_b: str | None = None,
    oid_view: str | None = None,
    cliente: type[httpx.Client] = httpx.Client,
) -> ResultadoLeitura:
    """Lê o nó vinculado, diff mascarado (dois oids) ou uma versão mascarada.

    O segredo só entra no cabeçalho da conexão. Não é guardado nem devolvido.
    """
    if not base_url.startswith("https://") or not _identidade_valida(node_name, node_group):
        return ResultadoLeitura("resposta_invalida", erro_sanitizado="resposta_invalida")
    if oid_view is not None:
        if oid_a is not None or oid_b is not None or not _OID.match(oid_view):
            return ResultadoLeitura("resposta_invalida", erro_sanitizado="resposta_invalida")
    elif (oid_a is None) != (oid_b is None):
        return ResultadoLeitura("resposta_invalida", erro_sanitizado="resposta_invalida")
    elif oid_a is not None and (not _OID.match(oid_a) or not _OID.match(oid_b or "")):
        return ResultadoLeitura("resposta_invalida", erro_sanitizado="resposta_invalida")

    base = base_url.rstrip("/")
    grupo = node_group or None
    node_full = f"{grupo}/{node_name}" if grupo else node_name
    try:
        with cliente(
            timeout=timeout_ms / 1000,
            verify=contexto_tls_estrito(),
            follow_redirects=False,
        ) as http:
            status_nos, nos = _consultar(http, f"{base}/nodes.json", segredo)
            if status_nos in (401, 403):
                return ResultadoLeitura(
                    "autenticacao_recusada",
                    erro_sanitizado="autenticacao_recusada",
                )
            if status_nos != 200 or not isinstance(nos, list):
                return ResultadoLeitura("indisponivel", erro_sanitizado="conector_indisponivel")

            escolhido: dict[str, Any] | None = None
            for item in nos:
                if not isinstance(item, dict) or item.get("name") != node_name:
                    continue
                if _grupo_do_no(item) != grupo:
                    continue
                if escolhido is not None:
                    return ResultadoLeitura(
                        "resposta_invalida",
                        erro_sanitizado="resposta_invalida",
                    )
                escolhido = item
            if escolhido is None:
                return ResultadoLeitura("no_ausente", erro_sanitizado="no_ausente")

            resultado = ResultadoLeitura(
                estado="disponivel",
                status=_status_publico(escolhido.get("status")),
                time=_instante_publico(escolhido.get("time")),
            )
            status_ver, corpo_ver = _consultar(
                http,
                f"{base}/node/version.json",
                segredo,
                {"node_full": node_full},
            )
            if status_ver == 200:
                resultado.history, resultado.versions = _versoes(corpo_ver)
            else:
                resultado.history = "indisponivel"

            if oid_view is not None:
                if resultado.history != "disponivel":
                    return resultado
                status_blob, corpo_blob = _consultar(
                    http,
                    f"{base}/node/version/view.json",
                    segredo,
                    {"node": node_name, "group": grupo or "", "oid": oid_view},
                )
                texto = _texto_json(corpo_blob)
                if status_blob != 200 or texto is None or texto.strip() in _ERROS_TEXTO:
                    return ResultadoLeitura(
                        "versao_ausente",
                        status=resultado.status,
                        time=resultado.time,
                        history=resultado.history,
                        versions=resultado.versions,
                        erro_sanitizado="versao_ausente",
                    )
                linhas, incompleto = _linhas_mascaradas(texto)
                resultado.lines = linhas
                resultado.masking_incomplete = incompleto
                return resultado

            if oid_a is None or oid_b is None:
                return resultado
            if resultado.history != "disponivel":
                return resultado

            textos: list[str] = []
            for oid in (oid_a, oid_b):
                status_blob, corpo_blob = _consultar(
                    http,
                    f"{base}/node/version/view.json",
                    segredo,
                    {"node": node_name, "group": grupo or "", "oid": oid},
                )
                texto = _texto_json(corpo_blob)
                if status_blob != 200 or texto is None or texto.strip() in _ERROS_TEXTO:
                    return ResultadoLeitura(
                        "versao_ausente",
                        status=resultado.status,
                        time=resultado.time,
                        history=resultado.history,
                        versions=resultado.versions,
                        erro_sanitizado="versao_ausente",
                    )
                textos.append(texto)
            inclusoes, remocoes, incompleto = comparar_mascarado(textos[0], textos[1])
            resultado.added = inclusoes
            resultado.removed = remocoes
            resultado.masking_incomplete = incompleto
            return resultado
    except BaseException:  # noqa: BLE001 - falha de transporte vira estado, sem corpo
        return ResultadoLeitura("indisponivel", erro_sanitizado="conector_indisponivel")
