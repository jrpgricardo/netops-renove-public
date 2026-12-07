"""T136 · Servidor mTLS do worker (FR-032, FR-039, ADR-0010).

**Aceita apenas certificado emitido pela CA interna da instalação, e exige claim
válida. Encerra o canal em qualquer outro caso.**

O que este servidor atende, desde a revisão de isolamento de 2026-08-27:

* ``GET /healthz`` — saúde do worker, para o painel (FR-039). Exige mTLS como
  todo o resto: uma sonda sem certificado seria superfície não autenticada num
  serviço cuja razão de existir é ser autenticado.
* ``GET /v2/capabilities`` — tipos de autenticação reconhecidos, sob claim.
* ``POST /v2/connector-check`` — verificação de saúde de conector, sob claim com
  ``connector.check`` (FR-028, ADR-0016). O segredo chega no corpo **por este
  canal mTLS e por nenhum outro**, é usado na conexão e descartado; o que volta
  é estado, duração e erro já sanitizado.
* ``POST /v2/nautobot-inventory`` — leitura paginada do inventário Nautobot, sob
  claim com ``connector.sync``. Somente GET no conector; o que volta é inventário
  sanitizado.
* ``POST /v2/oxidized-leitura`` — status, versões e diff mascarado de um nó
  Oxidized já vinculado. Somente GET. A configuração bruta não volta.

O **preflight saiu daqui**: quem consulta o cofre é a aplicação, porque o worker
não alcança o cofre (``probe-v2``). O servidor permanece porque a fronteira de
entrada continua existindo — é por ela que o painel enxerga o worker.

A REGRA QUE ESTE ARQUIVO TORNA VERDADEIRA: **o corpo e a query nunca são fonte
de escopo nem de permissão.** Um cliente pode alegar qualquer ``org_id``; a
claim assinada é a única fonte deste lado. Aceitar a alegação transformaria a
fronteira autenticada em fronteira decorativa, e é o modo de falha que FR-020 e
SR-005 proíbem.
"""

from __future__ import annotations

import os
import ssl
from dataclasses import asdict
from pathlib import Path
from typing import Any, Final, Literal

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from netops_worker import __version__
from netops_worker.connectors.check import CAMINHO_DE_SAUDE, verificar
from netops_worker.connectors.nautobot_inventory import buscar_pagina
from netops_worker.connectors.oxidized_leitura import ler_backup
from netops_worker.identity.claim import (
    ClaimInvalidaError,
    ClaimVerificada,
    autoriza,
    carregar_chaves_publicas,
    validar_claim,
)
from netops_worker.identity.clock import medir_deriva

#: Cabeçalho que transporta a claim. O nome está no contrato probe-v2.
CABECALHO_CLAIM: Final = "x-service-claim"

app = FastAPI(title="netops-worker", version=__version__, docs_url=None, redoc_url=None)


def _config(nome: str, padrao: str | None = None) -> str:
    valor = os.environ.get(nome, padrao)
    if valor is None:
        raise RuntimeError(f"configuração ausente: {nome}")
    return valor


def contexto_ssl() -> ssl.SSLContext:
    """mTLS obrigatório: cliente sem certificado da CA interna não estabelece canal.

    ``CERT_REQUIRED`` recusa no handshake, antes de qualquer rota ser alcançada.
    É onde a recusa deve acontecer: um pedido que chega ao roteador já custou
    parsing, e o custo é do lado que não deveria ter passado.
    """
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_verify_locations(cafile=_config("WORKER_TLS_CA"))
    ctx.load_cert_chain(certfile=_config("WORKER_TLS_CERT"), keyfile=_config("WORKER_TLS_KEY"))
    return ctx


def _chaves() -> dict[str, Ed25519PublicKey]:
    return carregar_chaves_publicas(Path(_config("WORKER_CLAIM_KEYS_DIR")))


def exigir_claim(token: str | None, acao: str) -> ClaimVerificada:
    """Valida a claim e a autorização para a ação. Recusa é 401 ou 403.

    A distinção importa: 401 diz "sua credencial não vale", 403 diz "vale, mas
    não para isto". Confundi-las manda quem investiga para o lugar errado.
    """
    if not token:
        raise HTTPException(status_code=401, detail="claim_ausente")
    try:
        claim = validar_claim(token, _chaves(), _config("WORKER_CLAIM_AUDIENCE"))
    except ClaimInvalidaError as e:
        # O motivo é categoria fechada, nunca a mensagem crua da biblioteca de
        # criptografia — ela pode ecoar conteúdo do que foi apresentado.
        raise HTTPException(status_code=401, detail=e.motivo) from e

    if not autoriza(claim, acao):
        raise HTTPException(status_code=403, detail="acao_nao_autorizada")
    return claim


@app.get("/healthz")
async def healthz(request: Request) -> dict[str, object]:
    """Saúde do worker. NÃO reporta o cofre: ele não o alcança (probe-v2).

    Reportar uma dependência que não se tem seria estado inventado. O estado de
    TEMPO é reportado separado de falha de certificado (FR-034, ADR-0012),
    porque as duas causas pedem ações diferentes.
    """
    # A referência de tempo vem do cabeçalho `date` da contraparte, quando
    # presente. O worker não consulta NTP: não tem egress além de web:3443.
    referencia = request.headers.get("x-request-time")
    relogio = medir_deriva(float(referencia) if referencia else None)

    return {
        "status": "ok",
        "version": __version__,
        "tempo": {
            "estado": relogio.estado.value,
            "deriva_s": relogio.deriva_s,
            "detalhe": relogio.detalhe,
        },
        # Sem campo de cofre e sem campo de banco: o worker não tem nem um nem
        # outro, e uma chave nula aqui sugeriria que tem e está fora.
    }


@app.get("/v2/capabilities")
async def capabilities(
    x_service_claim: str | None = Header(default=None),
) -> list[dict[str, object]]:
    """Tipos de autenticação que esta versão reconhece.

    Exige claim com `preflight.run`: mesmo uma leitura da fronteira precisa de
    identidade verificada, senão a superfície vira mapa gratuito do que existe.
    """
    exigir_claim(x_service_claim, "preflight.run")
    return [
        {"auth_method": "ssh_password", "supported": False, "notes": "chega no Incremento 2"},
        {"auth_method": "ssh_key", "supported": False, "notes": "chega no Incremento 2"},
        {"auth_method": "api_token", "supported": False, "notes": "chega no Incremento 2"},
    ]


class PedidoDeVerificacao(BaseModel):
    """Corpo de ``/v2/connector-check``.

    ``org_id`` e ``environment_id`` **não existem aqui de propósito**: o escopo
    vem da claim assinada, e aceitá-lo no corpo devolveria ao cliente o poder de
    escolher de quem é o conector (FR-020, SR-005).
    """

    kind: str = Field(pattern="^(nautobot|oxidized)$")
    base_url: str = Field(min_length=8, max_length=2048)
    #: Valor da credencial. Vive nesta requisição e na conexão de saída. Nunca
    #: é registrado, ecoado na resposta nem persistido (ADR-0016).
    secret: str = Field(min_length=1, max_length=8192, repr=False)
    timeout_ms: int = Field(default=5_000, ge=250, le=30_000)


class RespostaDeVerificacao(BaseModel):
    """O que atravessa a fronteira de volta. Não há campo para eco do pedido."""

    state: str
    duration_ms: int
    sanitized_error: str | None = None


@app.post("/v2/connector-check", response_model=RespostaDeVerificacao)
async def connector_check(
    pedido: PedidoDeVerificacao,
    x_service_claim: str | None = Header(default=None),
) -> RespostaDeVerificacao:
    """UMA leitura no conector do cliente, classificada e sanitizada.

    A ação exigida é ``connector.check``, **separada de leitura**: quem consulta
    o estado registrado não precisa poder consumir a credencial e alcançar a
    rede do cliente (matriz de permissão do 1B).
    """
    claim = exigir_claim(x_service_claim, "connector.check")
    if claim.escopo is None:
        # Verificação de conector é operação de TENANT. Uma claim de sistema
        # chegando aqui significa que a aplicação montou o pedido errado, e
        # aceitá-la verificaria um conector sem dono identificado.
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")

    if not pedido.base_url.startswith("https://"):
        # A credencial só sai por canal cifrado. Sem isto, um `base_url` em
        # texto claro entregaria o segredo à primeira rede intermediária.
        raise HTTPException(status_code=400, detail="destino_nao_cifrado")
    if pedido.kind not in CAMINHO_DE_SAUDE:
        raise HTTPException(status_code=400, detail="tipo_desconhecido")

    resultado = verificar(pedido.kind, pedido.base_url, pedido.secret, pedido.timeout_ms)
    return RespostaDeVerificacao(
        state=resultado.estado,
        duration_ms=resultado.duracao_ms,
        sanitized_error=resultado.erro_sanitizado,
    )


class PedidoDeInventarioNautobot(BaseModel):
    """Corpo de ``/v2/nautobot-inventory``.

    O escopo vem da claim assinada — ``org_id`` e ``environment_id`` não existem
    aqui de propósito (FR-020, SR-005).

    ``resource`` escolhe o endpoint GET (devices/interfaces/ip_addresses/racks/
    platforms). Default ``devices`` preserva o contrato do Incremento 3.
    """

    base_url: str = Field(min_length=8, max_length=2048)
    secret: str = Field(min_length=1, max_length=8192, repr=False)
    timeout_ms: int = Field(default=5_000, ge=250, le=30_000)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=500)
    resource: Literal[
        "devices", "interfaces", "ip_addresses", "racks", "platforms"
    ] = "devices"


class ItemInventarioNautobot(BaseModel):
    """Campos sanitizados possíveis; só os preenchidos pelo recurso pedido contam."""

    id: str
    name: str | None = None
    serial: str | None = None
    primary_ip: str | None = None
    site: str | None = None
    manufacturer: str | None = None
    model: str | None = None
    status: str | None = None
    tags: list[str] = []
    device_nautobot_id: str | None = None
    enabled: bool | None = None
    mtu: int | None = None
    mac_address: str | None = None
    type_label: str | None = None
    address: str | None = None
    dns_name: str | None = None


# Alias retrocompatível com testes/clientes do Inc 3.
DispositivoInventario = ItemInventarioNautobot


class RespostaDeInventarioNautobot(BaseModel):
    count: int
    results: list[ItemInventarioNautobot]
    next_offset: int | None = None
    resource: str = "devices"


@app.post("/v2/nautobot-inventory", response_model=RespostaDeInventarioNautobot)
async def nautobot_inventory(
    pedido: PedidoDeInventarioNautobot,
    x_service_claim: str | None = Header(default=None),
) -> RespostaDeInventarioNautobot:
    """UMA página de inventário Nautobot, sanitizada.

    A ação exigida é ``connector.sync``: quem lê o estado registrado não precisa
    poder consumir a credencial e alcançar a rede do cliente.
    """
    claim = exigir_claim(x_service_claim, "connector.sync")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")

    if not pedido.base_url.startswith("https://"):
        raise HTTPException(status_code=400, detail="destino_nao_cifrado")

    resultado = buscar_pagina(
        pedido.base_url,
        pedido.secret,
        pedido.offset,
        pedido.limit,
        pedido.timeout_ms,
        resource=pedido.resource,
    )
    if resultado.erro_sanitizado is not None:
        raise HTTPException(
            status_code=502,
            detail={
                "state": resultado.estado,
                "sanitized_error": resultado.erro_sanitizado,
            },
        )

    return RespostaDeInventarioNautobot(
        count=resultado.count or 0,
        results=[ItemInventarioNautobot.model_validate(asdict(d)) for d in resultado.results],
        next_offset=resultado.next_offset,
        resource=pedido.resource,
    )


class PedidoDeLeituraOxidized(BaseModel):
    """Corpo de ``/v2/oxidized-leitura``. O escopo vem da claim, não do corpo."""

    base_url: str = Field(min_length=8, max_length=2048)
    secret: str = Field(min_length=1, max_length=8192, repr=False)
    timeout_ms: int = Field(default=5_000, ge=250, le=30_000)
    node_name: str = Field(min_length=1, max_length=128)
    node_group: str | None = Field(default=None, max_length=128)
    oid_a: str | None = Field(default=None, max_length=64)
    oid_b: str | None = Field(default=None, max_length=64)
    oid_view: str | None = Field(default=None, max_length=64)


class VersaoOxidized(BaseModel):
    oid: str
    date: str | None = None


class RespostaDeLeituraOxidized(BaseModel):
    state: str
    status: str | None = None
    time: str | None = None
    history: str
    versions: list[VersaoOxidized]
    added: list[str]
    removed: list[str]
    lines: list[str] = []
    masking_incomplete: bool
    sanitized_error: str | None = None


@app.post("/v2/oxidized-leitura", response_model=RespostaDeLeituraOxidized)
async def oxidized_leitura(
    pedido: PedidoDeLeituraOxidized,
    x_service_claim: str | None = Header(default=None),
) -> RespostaDeLeituraOxidized:
    """Leitura do nó vinculado. A claim exige ``device.raw_output.read``.

    O navegador não escolhe a URL: ``base_url`` chega da aplicação, já tirado
    do conector do tenant. A resposta não tem o texto integral da configuração.
    """
    claim = exigir_claim(x_service_claim, "device.raw_output.read")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if not pedido.base_url.startswith("https://"):
        raise HTTPException(status_code=400, detail="destino_nao_cifrado")

    resultado = ler_backup(
        pedido.base_url,
        pedido.secret,
        pedido.node_name,
        pedido.node_group,
        pedido.timeout_ms,
        pedido.oid_a,
        pedido.oid_b,
        pedido.oid_view,
    )
    return RespostaDeLeituraOxidized(
        state=resultado.estado,
        status=resultado.status,
        time=resultado.time,
        history=resultado.history,
        versions=[VersaoOxidized(oid=v.oid, date=v.date) for v in resultado.versions],
        added=resultado.added,
        removed=resultado.removed,
        lines=resultado.lines,
        masking_incomplete=resultado.masking_incomplete,
        sanitized_error=resultado.erro_sanitizado,
    )


class PedidoDeValidacao(BaseModel):
    device_id: str
    platform_id: str
    address: str
    port: int = Field(ge=1, le=65535)
    auth_method: str = Field(pattern="^(ssh_password|ssh_key|api_token|https_basic)$")
    secret: dict[str, str] = Field(repr=False)
    fixed_addresses: list[str] = Field(default_factory=list)
    known_host_fingerprint: str | None = None
    include_discovery: bool = True
    timeout_ms: int = Field(default=8_000, ge=250, le=30_000)


class RespostaDeValidacao(BaseModel):
    verdict: str
    duration_ms: int
    sanitized_error: str | None = None
    observed_fingerprint: str | None = None
    observed_fingerprint_kind: str | None = None
    discovery: dict[str, object] | None = None


@app.post("/v3/validations", response_model=RespostaDeValidacao)
async def validar_dispositivo_v3(
    pedido: PedidoDeValidacao,
    x_service_claim: str | None = Header(default=None),
) -> RespostaDeValidacao:
    """Validação somente-leitura de dispositivo (probe-v3, ADR-0019)."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != pedido.device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")

    from netops_worker.devices.validate import PedidoValidacao, executar
    from netops_worker.redis.jti import consumir_jti, gravar_resultado_jti

    try:
        jti = consumir_jti(claim.jti)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    if jti.status == "replay" and jti.resultado:
        import json

        dados = json.loads(jti.resultado)
        return RespostaDeValidacao.model_validate(dados)

    resultado = executar(
        PedidoValidacao(
            device_id=pedido.device_id,
            platform_id=pedido.platform_id,
            address=pedido.address,
            port=pedido.port,
            auth_method=pedido.auth_method,
            secret=pedido.secret,
            fixed_addresses=pedido.fixed_addresses,
            known_host_fingerprint=pedido.known_host_fingerprint,
            include_discovery=pedido.include_discovery,
            timeout_ms=pedido.timeout_ms,
        ),
    )

    corpo = {
        "verdict": resultado.verdict,
        "duration_ms": resultado.duration_ms,
        "sanitized_error": resultado.sanitized_error,
        "observed_fingerprint": resultado.observed_fingerprint,
        "observed_fingerprint_kind": resultado.observed_fingerprint_kind,
        "discovery": resultado.discovery,
    }
    try:
        gravar_resultado_jti(claim.jti, corpo)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    return RespostaDeValidacao.model_validate(corpo)


class PedidoDeDescoberta(BaseModel):
    device_id: str
    platform_id: str
    address: str
    port: int = Field(ge=1, le=65535)
    auth_method: str = Field(pattern="^(ssh_password|ssh_key|api_token|https_basic)$")
    secret: dict[str, str] = Field(repr=False)
    fixed_addresses: list[str] = Field(default_factory=list)
    known_host_fingerprint: str | None = None
    timeout_ms: int = Field(default=8_000, ge=250, le=30_000)


class RespostaDeDescoberta(BaseModel):
    discovery: dict[str, object]
    duration_ms: int


@app.post("/v3/discovery", response_model=RespostaDeDescoberta)
async def descobrir_dispositivo_v3(
    pedido: PedidoDeDescoberta,
    x_service_claim: str | None = Header(default=None),
) -> RespostaDeDescoberta:
    """Coleta inventário somente-leitura pós-validação (probe-v3, FR-019)."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != pedido.device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")

    from netops_worker.devices.discover import (
        DescobertaIndisponivelError,
        PedidoDescoberta,
        executar,
    )

    try:
        resultado = executar(
            PedidoDescoberta(
                device_id=pedido.device_id,
                platform_id=pedido.platform_id,
                address=pedido.address,
                port=pedido.port,
                auth_method=pedido.auth_method,
                secret=pedido.secret,
                fixed_addresses=pedido.fixed_addresses,
                known_host_fingerprint=pedido.known_host_fingerprint,
                timeout_ms=pedido.timeout_ms,
            ),
        )
    except DescobertaIndisponivelError as e:
        raise HTTPException(
            status_code=422,
            detail={"verdict": e.verdict, "sanitized_error": e.sanitized_error},
        ) from e

    return RespostaDeDescoberta(discovery=resultado.discovery, duration_ms=resultado.duration_ms)


class PedidoFatosNapalm(BaseModel):
    """get_facts. Host e driver vêm do cadastro, não de escolha do browser."""

    device_id: str
    platform_id: str
    address: str
    port: int = Field(ge=1, le=65535)
    auth_method: str = Field(pattern="^(ssh_password|ssh_key)$")
    secret: dict[str, str] = Field(repr=False)
    known_host_fingerprint: str | None = None
    timeout_ms: int = Field(default=8_000, ge=250, le=30_000)


class RespostaFatosNapalm(BaseModel):
    outcome: str
    duration_ms: int
    sanitized_error: str | None = None
    driver: str | None = None
    hostname: str | None = None
    fqdn: str | None = None
    vendor: str | None = None
    model: str | None = None
    serial_number: str | None = None
    os_version: str | None = None
    uptime_seconds: int | None = None
    interface_names: list[str] = Field(default_factory=list)
    observed_fingerprint: str | None = None


@app.post("/v3/napalm-facts", response_model=RespostaFatosNapalm)
async def coletar_fatos_napalm(
    pedido: PedidoFatosNapalm,
    x_service_claim: str | None = Header(default=None),
) -> RespostaFatosNapalm:
    """NAPALM get_facts. Não é a descoberta por fabricante."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != pedido.device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")

    from netops_worker.devices.napalm_facts import coletar

    resultado = coletar(
        host=pedido.address,
        port=pedido.port,
        platform_id=pedido.platform_id,
        auth_method=pedido.auth_method,
        secret=pedido.secret,
        known_fingerprint=pedido.known_host_fingerprint,
        timeout_ms=pedido.timeout_ms,
    )
    return RespostaFatosNapalm(
        outcome=resultado.outcome,
        duration_ms=resultado.duration_ms,
        sanitized_error=resultado.sanitized_error,
        driver=resultado.driver,
        hostname=resultado.hostname,
        fqdn=resultado.fqdn,
        vendor=resultado.vendor,
        model=resultado.model,
        serial_number=resultado.serial_number,
        os_version=resultado.os_version,
        uptime_seconds=resultado.uptime_seconds,
        interface_names=resultado.interface_names or [],
        observed_fingerprint=resultado.observed_fingerprint,
    )


class InterfaceNapalm(BaseModel):
    name: str
    is_up: bool | None = None
    is_enabled: bool | None = None
    description: str | None = None
    last_flapped: float | None = None
    speed: float | None = None
    mtu: int | None = None
    mac_address: str | None = None


class RespostaInterfacesNapalm(BaseModel):
    outcome: str
    duration_ms: int
    sanitized_error: str | None = None
    driver: str | None = None
    source: str = "get_interfaces"
    interfaces: list[InterfaceNapalm] = Field(default_factory=list)
    observed_fingerprint: str | None = None


@app.post("/v3/napalm-interfaces", response_model=RespostaInterfacesNapalm)
async def coletar_interfaces_napalm(
    pedido: PedidoFatosNapalm,
    x_service_claim: str | None = Header(default=None),
) -> RespostaInterfacesNapalm:
    """NAPALM get_interfaces. Não chama get_facts."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != pedido.device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")

    from netops_worker.devices.napalm_facts import coletar_interfaces

    resultado = coletar_interfaces(
        host=pedido.address,
        port=pedido.port,
        platform_id=pedido.platform_id,
        auth_method=pedido.auth_method,
        secret=pedido.secret,
        known_fingerprint=pedido.known_host_fingerprint,
        timeout_ms=pedido.timeout_ms,
    )
    return RespostaInterfacesNapalm(
        outcome=resultado.outcome,
        duration_ms=resultado.duration_ms,
        sanitized_error=resultado.sanitized_error,
        driver=resultado.driver,
        source="get_interfaces",
        interfaces=[InterfaceNapalm.model_validate(item) for item in resultado.interfaces or []],
        observed_fingerprint=resultado.observed_fingerprint,
    )


class PedidoRotasNapalm(PedidoFatosNapalm):
    prefixo: str = Field(min_length=1, max_length=64)


class RespostaRotasNapalm(BaseModel):
    outcome: str
    duration_ms: int
    source: str = "get_route_to"
    sanitized_error: str | None = None
    driver: str | None = None
    routes: list[dict[str, Any]] = Field(default_factory=list)


class RespostaVizinhosNapalm(BaseModel):
    outcome: str
    duration_ms: int
    source: str = "get_bgp_neighbors"
    sanitized_error: str | None = None
    driver: str | None = None
    neighbors: list[dict[str, Any]] = Field(default_factory=list)


def _claim_coleta(claim_header: str | None, device_id: str) -> None:
    claim = exigir_claim(claim_header, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")


@app.post("/v3/napalm-routes", response_model=RespostaRotasNapalm)
async def coletar_rotas_napalm(
    pedido: PedidoRotasNapalm,
    x_service_claim: str | None = Header(default=None),
) -> RespostaRotasNapalm:
    """NAPALM get_route_to. Não chama os outros getters."""
    _claim_coleta(x_service_claim, pedido.device_id)
    from netops_worker.devices.napalm_facts import coletar_rotas

    resultado = coletar_rotas(
        host=pedido.address,
        port=pedido.port,
        platform_id=pedido.platform_id,
        auth_method=pedido.auth_method,
        secret=pedido.secret,
        known_fingerprint=pedido.known_host_fingerprint,
        timeout_ms=pedido.timeout_ms,
        prefixo=pedido.prefixo,
    )
    return RespostaRotasNapalm(
        outcome=resultado.outcome,
        duration_ms=resultado.duration_ms,
        sanitized_error=resultado.sanitized_error,
        driver=resultado.driver,
        routes=resultado.routes or [],
    )


@app.post("/v3/napalm-neighbors", response_model=RespostaVizinhosNapalm)
async def coletar_vizinhos_napalm(
    pedido: PedidoFatosNapalm,
    x_service_claim: str | None = Header(default=None),
) -> RespostaVizinhosNapalm:
    """NAPALM get_bgp_neighbors. Não é LLDP e não chama get_facts."""
    _claim_coleta(x_service_claim, pedido.device_id)
    from netops_worker.devices.napalm_facts import coletar_vizinhos

    resultado = coletar_vizinhos(
        host=pedido.address,
        port=pedido.port,
        platform_id=pedido.platform_id,
        auth_method=pedido.auth_method,
        secret=pedido.secret,
        known_fingerprint=pedido.known_host_fingerprint,
        timeout_ms=pedido.timeout_ms,
    )
    return RespostaVizinhosNapalm(
        outcome=resultado.outcome,
        duration_ms=resultado.duration_ms,
        sanitized_error=resultado.sanitized_error,
        driver=resultado.driver,
        source=resultado.source,
        neighbors=resultado.neighbors or [],
    )


class AlvoConjuntoNapalm(BaseModel):
    device_id: str
    platform_id: str
    address: str
    port: int = Field(ge=1, le=65535)
    auth_method: str = Field(pattern="^(ssh_password|ssh_key)$")
    secret: dict[str, str] = Field(repr=False)
    known_host_fingerprint: str | None = None
    timeout_ms: int = Field(default=8_000, ge=250, le=30_000)


class PedidoConjuntoNapalm(BaseModel):
    getter: str = Field(pattern="^(facts|interfaces|routes|neighbors)$")
    prefixo: str = ""
    alvos: list[AlvoConjuntoNapalm] = Field(min_length=1, max_length=8)


class ItemConjuntoNapalm(BaseModel):
    device_id: str
    outcome: str
    sanitized_error: str | None = None
    source: str
    driver: str | None = None
    routes: list[dict[str, Any]] = Field(default_factory=list)
    neighbors: list[dict[str, Any]] = Field(default_factory=list)
    interfaces: list[dict[str, Any]] = Field(default_factory=list)
    facts: dict[str, Any] | None = None


@app.post("/v3/napalm-collection", response_model=list[ItemConjuntoNapalm])
async def coletar_conjunto_napalm(
    pedido: PedidoConjuntoNapalm,
    x_service_claim: str | None = Header(default=None),
) -> list[ItemConjuntoNapalm]:
    """Um getter para o conjunto já autorizado. Sem retry de autenticação."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id:
        raise HTTPException(status_code=403, detail="conjunto_exige_claim_sem_dispositivo")

    from netops_worker.devices.napalm_nornir import AlvoColeta, executar_conjunto

    try:
        linhas = executar_conjunto(
            [
                AlvoColeta(
                    device_id=alvo.device_id,
                    platform_id=alvo.platform_id,
                    address=alvo.address,
                    port=alvo.port,
                    auth_method=alvo.auth_method,
                    secret=alvo.secret,
                    known_fingerprint=alvo.known_host_fingerprint,
                    timeout_ms=alvo.timeout_ms,
                )
                for alvo in pedido.alvos
            ],
            pedido.getter,
            pedido.prefixo,
        )
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    return [ItemConjuntoNapalm.model_validate(linha) for linha in linhas]


class PedidoVlanLivePrecheck(BaseModel):
    """W4-C / D-C-05 A — GETs transitórios bridge/port/vlan; sem inventário persistido."""

    device_id: str
    address: str
    port: int = Field(ge=1, le=65535)
    auth_method: str = Field(pattern="^(https_basic)$")
    secret: dict[str, str] = Field(repr=False)
    known_host_fingerprint: str | None = None
    phase: str = Field(pattern="^(pre|post)$")
    params: dict[str, object]
    timeout_ms: int = Field(default=8_000, ge=250, le=30_000)


class RespostaVlanLivePrecheck(BaseModel):
    ok: bool
    codigo: str | None = None
    phase: str
    summary: dict[str, object]
    duration_ms: int


@app.post("/v3/routeros/vlan-live-precheck", response_model=RespostaVlanLivePrecheck)
async def routeros_vlan_live_precheck_v3(
    pedido: PedidoVlanLivePrecheck,
    x_service_claim: str | None = Header(default=None),
) -> RespostaVlanLivePrecheck:
    """Pré/pós-checagem live RouterOS — somente GET (ADR-0038). Claim: device.validate."""
    claim = exigir_claim(x_service_claim, "device.validate")
    if claim.escopo is None:
        raise HTTPException(status_code=403, detail="escopo_de_tenant_exigido")
    if claim.device_id and claim.device_id != pedido.device_id:
        raise HTTPException(status_code=403, detail="device_id_divergente")

    from netops_worker.devices.routeros_vlan_live import executar_live_precheck

    resultado = executar_live_precheck(
        host=pedido.address,
        port=pedido.port,
        auth_method=pedido.auth_method,
        secret=pedido.secret,
        known_fingerprint=pedido.known_host_fingerprint,
        phase=pedido.phase,  # type: ignore[arg-type]
        params_raw=dict(pedido.params),
        timeout_ms=pedido.timeout_ms,
    )
    return RespostaVlanLivePrecheck(
        ok=resultado.ok,
        codigo=resultado.codigo,
        phase=resultado.phase,
        summary=resultado.summary,
        duration_ms=resultado.duration_ms,
    )


@app.get("/v3/capabilities")
async def capabilities_v3(
    x_service_claim: str | None = Header(default=None),
) -> list[dict[str, object]]:
    exigir_claim(x_service_claim, "preflight.run")
    return [
        {
            "vendor": "cisco",
            "platform": "ios-xe",
            "phase": "A",
            "auth_methods": ["ssh_password", "ssh_key"],
        },
        {
            "vendor": "cisco",
            "platform": "cml",
            "phase": "A",
            "auth_methods": ["api_token"],
        },
        {
            "vendor": "fortinet",
            "platform": "fortios",
            "phase": "A",
            "auth_methods": ["ssh_password", "ssh_key", "api_token"],
        },
        {
            "vendor": "juniper",
            "platform": "junos",
            "phase": "B",
            "auth_methods": ["ssh_password", "ssh_key"],
        },
        {
            "vendor": "mikrotik",
            "platform": "routeros",
            "phase": "B",
            "auth_methods": ["ssh_password", "ssh_key", "https_basic"],
        },
    ]


def main() -> None:  # pragma: no cover - ponto de entrada
    import uvicorn

    uvicorn.run(
        app,
        host="0.0.0.0",  # noqa: S104 - rede interna da instalação, atrás de mTLS
        port=8443,
        ssl_keyfile=_config("WORKER_TLS_KEY"),
        ssl_certfile=_config("WORKER_TLS_CERT"),
        ssl_ca_certs=_config("WORKER_TLS_CA"),
        ssl_cert_reqs=ssl.CERT_REQUIRED,
        log_level="info",
    )


class PedidoBatfishAnalyze(BaseModel):
    case_kind: str
    params: dict[str, str] = Field(default_factory=dict)
    config_texts: dict[str, str] = Field(default_factory=dict)
    # ``host`` do cliente é ignorado de propósito (SEC): o coordenador vem só
    # de NETOPS_BATFISH_HOST no worker.
    host: str | None = None


class RespostaBatfishAnalyze(BaseModel):
    outcome: str
    limitations: str
    summary: str


@app.post("/v3/batfish-analyze", response_model=RespostaBatfishAnalyze)
async def batfish_analyze_v3(
    pedido: PedidoBatfishAnalyze,
    x_service_claim: str | None = Header(default=None),
) -> RespostaBatfishAnalyze:
    """Análise Batfish com configs no corpo (sem PG/OpenBao)."""
    exigir_claim(x_service_claim, "batfish.validate")
    import asyncio

    from netops_worker.batfish_analyze import analisar

    # Destino do coordenador: só env do worker — nunca o host do pedido.
    # pybatfish é bloqueante: fora do event loop (Devin).
    r = await asyncio.to_thread(
        lambda: analisar(
            case_kind=pedido.case_kind,
            params=pedido.params,
            config_texts=pedido.config_texts,
            host=None,
        )
    )
    return RespostaBatfishAnalyze(
        outcome=r.outcome, limitations=r.limitations, summary=r.summary
    )

