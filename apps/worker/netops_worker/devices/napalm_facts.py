"""Coleta NAPALM — drivers por plataforma (ios/eos/junos/fortios/ros).

`NETOPS_NAPALM_MOTOR=lab_fixture` mantém o simulador de testes. Sem isso, usa
o driver NAPALM real mapeado pela plataforma. A conexão fecha no sucesso e na
falha. O pin vai para o known_hosts que o Netmiko carrega com `ssh_strict`.
"""

from __future__ import annotations

import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import paramiko

from netops_worker.devices.host_identity_gate import gate_ssh_sem_pin
from netops_worker.devices.ssh_trusted import obter_chave_remota

DRIVER_IOS = "ios"
PLATAFORMA_IOS_XE = "ios-xe"
DRIVER_POR_PLATAFORMA: dict[str, str] = {
    "ios-xe": "ios",
    "eos": "eos",
    "junos": "junos",
    "fortios": "fortios",
    "routeros": "ros",
}
_METODOS = frozenset({"ssh_password", "ssh_key", "https_basic", "api_token"})
_ATRIBUTOS_ROTA = (
    "local_as", "remote_as", "local_preference", "preference2", "metric", "metric2", "level",
)


class CapacidadeNaoSuportadaError(Exception):
    """O getter existe, mas esta resposta não é uma coleção utilizável."""


class DriverNapalm(Protocol):
    def open(self) -> None: ...

    def close(self) -> None: ...

    def get_facts(self) -> dict[str, Any]: ...

    def get_interfaces(self) -> dict[str, Any]: ...


@dataclass
class ResultadoFatos:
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
    interface_names: list[str] | None = None
    observed_fingerprint: str | None = None


@dataclass
class ResultadoInterfaces:
    outcome: str
    duration_ms: int
    sanitized_error: str | None = None
    driver: str | None = None
    source: str = "get_interfaces"
    interfaces: list[dict[str, Any]] | None = None
    observed_fingerprint: str | None = None


def argumentos_ssh(
    porta: int,
    timeout_s: int,
    arquivo_chaves: str,
    pkey: paramiko.PKey | None,
) -> dict[str, Any]:
    """Argumentos repassados ao Netmiko pelo NAPALM. A verificação fica ligada."""
    args: dict[str, Any] = {
        "transport": "ssh",
        "ssh_strict": True,
        "system_host_keys": False,
        "alt_host_keys": True,
        "alt_key_file": arquivo_chaves,
        "port": porta,
        "conn_timeout": timeout_s,
        "auth_timeout": timeout_s,
        "banner_timeout": timeout_s,
        "allow_agent": False,
        "force_no_enable": True,
    }
    if pkey is not None:
        args["pkey"] = pkey
        args["use_keys"] = True
    return args


def _texto(valor: object, limite: int = 256) -> str | None:
    if not isinstance(valor, str):
        return None
    limpo = valor.strip()
    if not limpo or len(limpo) > limite:
        return None
    return limpo


def _uptime(valor: object) -> int | None:
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    segundos = int(valor)
    if segundos < 0:
        return None
    return segundos


def normalizar(facts: dict[str, Any]) -> dict[str, Any]:
    nomes: list[str] = []
    bruto = facts.get("interface_list")
    if isinstance(bruto, list):
        for item in bruto:
            nome = _texto(item, 64)
            if nome:
                nomes.append(nome)
            if len(nomes) == 200:
                break
    return {
        "hostname": _texto(facts.get("hostname")),
        "fqdn": _texto(facts.get("fqdn")),
        "vendor": _texto(facts.get("vendor")),
        "model": _texto(facts.get("model")),
        "serial_number": _texto(facts.get("serial_number")),
        "os_version": _texto(facts.get("os_version")),
        "uptime_seconds": _uptime(facts.get("uptime")),
        "interface_names": nomes,
    }


def _presente_texto(dados: dict[str, Any], chave: str, limite: int) -> str | None:
    valor = dados.get(chave)
    if not isinstance(valor, str):
        return None
    return valor.strip()[:limite]


def _presente_numero(dados: dict[str, Any], chave: str) -> float | None:
    if chave not in dados:
        return None
    valor = dados[chave]
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    return float(valor)


def _presente_inteiro(dados: dict[str, Any], chave: str) -> int | None:
    if chave not in dados:
        return None
    valor = dados[chave]
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    if isinstance(valor, float) and not valor.is_integer():
        return None
    return int(valor)


def _presente_bool(dados: dict[str, Any], chave: str) -> bool | None:
    valor = dados.get(chave)
    if not isinstance(valor, bool):
        return None
    return valor


def normalizar_interfaces(bruto: dict[str, Any]) -> list[dict[str, Any]]:
    """Campos documentados de get_interfaces. Chave ausente permanece nula."""
    saida: list[dict[str, Any]] = []
    for nome, dados in bruto.items():
        limpo = _texto(nome, 64)
        if not limpo or not isinstance(dados, dict):
            continue
        saida.append(
            {
                "name": limpo,
                "is_up": _presente_bool(dados, "is_up"),
                "is_enabled": _presente_bool(dados, "is_enabled"),
                "description": _presente_texto(dados, "description", 256),
                "last_flapped": _presente_numero(dados, "last_flapped"),
                "speed": _presente_numero(dados, "speed"),
                "mtu": _presente_inteiro(dados, "mtu"),
                "mac_address": _presente_texto(dados, "mac_address", 64),
            }
        )
        if len(saida) == 200:
            break
    return saida


def _codigo(erro: BaseException) -> str:
    nome = type(erro).__name__.lower()
    if "auth" in nome:
        return "autenticacao_recusada"
    if "timeout" in nome or "connection" in nome:
        return "conexao_falhou"
    return "coleta_falhou"


def _rotulo(host: str, port: int) -> str:
    return host if port == 22 else f"[{host}]:{port}"


def gravar_known_hosts(host: str, port: int, chave: paramiko.PKey, caminho: str) -> None:
    tabela = paramiko.HostKeys()
    tabela.add(_rotulo(host, port), chave.get_name(), chave)
    tabela.save(caminho)


def driver_para_plataforma(platform_id: str) -> str | None:
    return DRIVER_POR_PLATAFORMA.get(platform_id)


def abrir_napalm(
    hostname: str,
    username: str,
    password: str,
    timeout: int,
    optional_args: dict[str, Any],
    platform_id: str = PLATAFORMA_IOS_XE,
) -> DriverNapalm:
    from netops_worker.devices.napalm_lab import LabNapalmDriver, motor_napalm_selecionado

    # 0064 · lab_fixture: SSH real + getters fixture (sim não é CLI IOS).
    if motor_napalm_selecionado() == "lab_fixture":
        return LabNapalmDriver(hostname, username, password, timeout, optional_args)

    nome = driver_para_plataforma(platform_id)
    if not nome:
        raise CapacidadeNaoSuportadaError(f"plataforma_sem_driver:{platform_id}")

    import napalm

    fabrica = napalm.get_network_driver(nome)
    driver: DriverNapalm = fabrica(hostname, username, password, timeout, optional_args)
    return driver


@dataclass
class _Coleta:
    outcome: str
    duration_ms: int
    sanitized_error: str | None = None
    driver_nome: str | None = None
    observed_fingerprint: str | None = None
    payload: Any = None


def executar(
    host: str,
    port: int,
    platform_id: str,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    ler: Any,
    abrir: Any = abrir_napalm,
    observar: Any = obter_chave_remota,
    gravar: Any = gravar_known_hosts,
) -> _Coleta:
    import time

    inicio = time.monotonic()

    def falha(codigo: str, fp: str | None = None) -> _Coleta:
        return _Coleta(
            outcome="falha",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error=codigo,
            observed_fingerprint=fp,
        )

    nome_driver_esperado = driver_para_plataforma(platform_id)
    if not nome_driver_esperado:
        return falha("plataforma_nao_suportada")
    if auth_method not in _METODOS:
        return falha("metodo_incompativel")

    # FortiOS / API token: HTTPS — pin SSH não se aplica da mesma forma.
    usa_ssh = auth_method in {"ssh_password", "ssh_key"}
    if usa_ssh:
        bloqueio = gate_ssh_sem_pin(known_fingerprint, rotulo=platform_id.upper())
        if bloqueio is not None:
            return falha("host_identity_pending")

    timeout_s = max(1, timeout_ms // 1000)
    fp: str | None = known_fingerprint
    chave = None
    if usa_ssh:
        remoto = observar(host, port, timeout_s)
        if remoto is None:
            return falha("conexao_falhou")
        chave, fp = remoto
        if fp != known_fingerprint:
            return falha("host_identity_untrusted", fp)

    username = secret.get("username") or "admin"
    password = secret.get("password", "") or secret.get("token", "")
    pkey = None
    if auth_method == "ssh_key":
        import io

        try:
            pkey = paramiko.RSAKey.from_private_key(io.StringIO(secret.get("private_key", "")))
        except Exception:
            return falha("autenticacao_recusada", fp)

    arquivo = tempfile.NamedTemporaryFile(prefix="napalm-host-", suffix=".keys", delete=False)
    caminho = arquivo.name
    arquivo.close()
    driver: DriverNapalm | None = None
    try:
        opcionais: dict[str, Any]
        if usa_ssh and chave is not None:
            gravar(host, port, chave, caminho)
            opcionais = argumentos_ssh(port, timeout_s, caminho, pkey)
            if opcionais.get("ssh_strict") is not True:
                return falha("coleta_falhou", fp)
        else:
            opcionais = {"port": port}
            if platform_id == "fortios":
                opcionais["ssl_verify"] = False
        try:
            driver = abrir(
                host, username, password, timeout_s, opcionais, platform_id=platform_id
            )
        except TypeError:
            driver = abrir(host, username, password, timeout_s, opcionais)
        driver.open()
        payload = ler(driver)
        nome_driver = getattr(driver, "driver_name", nome_driver_esperado)
        if not isinstance(nome_driver, str) or not nome_driver:
            nome_driver = nome_driver_esperado
        return _Coleta(
            outcome="sucesso",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            driver_nome=nome_driver,
            observed_fingerprint=fp,
            payload=payload,
        )
    except (NotImplementedError, CapacidadeNaoSuportadaError):
        return _Coleta(
            outcome="capacidade_nao_suportada",
            duration_ms=int((time.monotonic() - inicio) * 1000),
            sanitized_error="capacidade_nao_suportada",
            observed_fingerprint=fp,
        )
    except BaseException as erro:  # noqa: BLE001 - o texto da biblioteca pode carregar segredo
        return falha(_codigo(erro), fp)
    finally:
        if driver is not None:
            try:
                driver.close()
            except Exception:  # noqa: S110 - o texto do close pode repetir a senha
                pass
        Path(caminho).unlink(missing_ok=True)


def coletar(
    host: str,
    port: int,
    platform_id: str,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    abrir: Any = abrir_napalm,
    observar: Any = obter_chave_remota,
    gravar: Any = gravar_known_hosts,
) -> ResultadoFatos:
    sessao = executar(
        host, port, platform_id, auth_method, secret, known_fingerprint, timeout_ms,
        lambda driver: normalizar(driver.get_facts()),
        abrir, observar, gravar,
    )
    fatos = sessao.payload or {}
    return ResultadoFatos(
        outcome=sessao.outcome,
        duration_ms=sessao.duration_ms,
        sanitized_error=sessao.sanitized_error,
        driver=sessao.driver_nome,
        hostname=fatos.get("hostname"),
        fqdn=fatos.get("fqdn"),
        vendor=fatos.get("vendor"),
        model=fatos.get("model"),
        serial_number=fatos.get("serial_number"),
        os_version=fatos.get("os_version"),
        uptime_seconds=fatos.get("uptime_seconds"),
        interface_names=fatos.get("interface_names"),
        observed_fingerprint=sessao.observed_fingerprint,
    )


def coletar_interfaces(
    host: str,
    port: int,
    platform_id: str,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    abrir: Any = abrir_napalm,
    observar: Any = obter_chave_remota,
    gravar: Any = gravar_known_hosts,
) -> ResultadoInterfaces:
    sessao = executar(
        host, port, platform_id, auth_method, secret, known_fingerprint, timeout_ms,
        lambda driver: normalizar_interfaces(driver.get_interfaces()),
        abrir, observar, gravar,
    )
    return ResultadoInterfaces(
        outcome=sessao.outcome,
        duration_ms=sessao.duration_ms,
        sanitized_error=sessao.sanitized_error,
        driver=sessao.driver_nome,
        interfaces=sessao.payload,
        observed_fingerprint=sessao.observed_fingerprint,
    )


def prefixo_ipv4(texto: str) -> str | None:
    """Só a forma canônica sai daqui. O texto original não entra no comando."""
    import ipaddress

    try:
        rede = ipaddress.ip_network(texto, strict=False)
    except ValueError:
        return None
    if rede.version != 4:
        return None
    return str(rede)


def _atributos_rota(dados: dict[str, Any]) -> dict[str, Any] | None:
    if "protocol_attributes" not in dados:
        return None
    bruto = dados["protocol_attributes"]
    if not isinstance(bruto, dict):
        return None
    saida: dict[str, Any] = {}
    for chave in _ATRIBUTOS_ROTA:
        if chave not in bruto:
            continue
        saida[chave] = _presente_inteiro(bruto, chave)
    for chave in ("peer_id", "as_path"):
        if chave in bruto:
            saida[chave] = _presente_texto(bruto, chave, 256)
    if "communities" in bruto and isinstance(bruto["communities"], list):
        comunidades = []
        for item in bruto["communities"]:
            if isinstance(item, str) and item.strip():
                comunidades.append(item.strip()[:64])
            if len(comunidades) == 32:
                break
        saida["communities"] = comunidades
    return saida


def normalizar_rotas(bruto: object) -> list[dict[str, Any]]:
    if not isinstance(bruto, dict):
        raise CapacidadeNaoSuportadaError()
    saida: list[dict[str, Any]] = []
    for destino, caminhos in bruto.items():
        prefixo = _texto(destino, 64)
        if not prefixo:
            continue
        lista = caminhos if isinstance(caminhos, list) else [caminhos]
        for caminho in lista:
            if not isinstance(caminho, dict):
                continue
            saida.append({
                "destination": prefixo,
                "protocol": _presente_texto(caminho, "protocol", 32),
                "current_active": _presente_bool(caminho, "current_active"),
                "last_active": _presente_bool(caminho, "last_active"),
                "age": _presente_inteiro(caminho, "age"),
                "next_hop": _presente_texto(caminho, "next_hop", 64),
                "outgoing_interface": _presente_texto(caminho, "outgoing_interface", 64),
                "selected_next_hop": _presente_bool(caminho, "selected_next_hop"),
                "preference": _presente_inteiro(caminho, "preference"),
                "inactive_reason": _presente_texto(caminho, "inactive_reason", 128),
                "routing_table": _presente_texto(caminho, "routing_table", 64),
                "protocol_attributes": _atributos_rota(caminho),
            })
            if len(saida) == 200:
                return saida
    return saida


def _familias(dados: dict[str, Any]) -> list[dict[str, Any]] | None:
    if "address_family" not in dados:
        return None
    bruto = dados["address_family"]
    if not isinstance(bruto, dict):
        return None
    saida = []
    for nome, item in bruto.items():
        familia = _texto(str(nome), 32)
        if not familia or not isinstance(item, dict):
            continue
        saida.append({
            "family": familia,
            "received_prefixes": _presente_inteiro(item, "received_prefixes"),
            "accepted_prefixes": _presente_inteiro(item, "accepted_prefixes"),
            "sent_prefixes": _presente_inteiro(item, "sent_prefixes"),
        })
        if len(saida) == 8:
            break
    return saida


def normalizar_vizinhos(bruto: object) -> list[dict[str, Any]]:
    if not isinstance(bruto, dict):
        raise CapacidadeNaoSuportadaError()
    saida: list[dict[str, Any]] = []
    for vrf, bloco in bruto.items():
        nome = _texto(vrf, 64)
        if not nome or not isinstance(bloco, dict):
            continue
        pares = bloco.get("peers")
        if not isinstance(pares, dict):
            continue
        for peer, dados in pares.items():
            endereco = _texto(peer, 64)
            if not endereco or not isinstance(dados, dict):
                continue
            saida.append({
                "vrf": nome,
                "router_id": _presente_texto(bloco, "router_id", 64),
                "peer": endereco,
                "local_as": _presente_inteiro(dados, "local_as"),
                "remote_as": _presente_inteiro(dados, "remote_as"),
                "remote_id": _presente_texto(dados, "remote_id", 64),
                "is_up": _presente_bool(dados, "is_up"),
                "is_enabled": _presente_bool(dados, "is_enabled"),
                "description": _presente_texto(dados, "description", 256),
                "uptime": _presente_inteiro(dados, "uptime"),
                "address_families": _familias(dados),
            })
            if len(saida) == 200:
                return saida
    return saida


def normalizar_lldp(bruto: object) -> list[dict[str, Any]]:
    """LLDP quando não há par BGP. O nome do vizinho sai em `name`."""
    if not isinstance(bruto, dict):
        raise CapacidadeNaoSuportadaError()
    saida: list[dict[str, Any]] = []
    for iface, vizinhos in bruto.items():
        if not isinstance(vizinhos, list):
            continue
        porta_local = _texto(str(iface), 64)
        for item in vizinhos:
            if not isinstance(item, dict):
                continue
            nome = _presente_texto(item, "hostname", 64)
            if not nome:
                continue
            saida.append({
                "name": nome,
                "local_interface": porta_local,
                "remote": _presente_texto(item, "port", 64),
            })
            if len(saida) == 200:
                return saida
    return saida


def ler_vizinhos(driver: Any) -> tuple[str, list[dict[str, Any]]]:
    bgp: list[dict[str, Any]] = []
    try:
        bgp = normalizar_vizinhos(driver.get_bgp_neighbors())
    except (NotImplementedError, CapacidadeNaoSuportadaError):
        bgp = []
    if bgp:
        return "get_bgp_neighbors", bgp
    obter = getattr(driver, "get_lldp_neighbors", None)
    if not callable(obter):
        return "get_bgp_neighbors", []
    try:
        lldp = normalizar_lldp(obter())
    except (NotImplementedError, CapacidadeNaoSuportadaError):
        return "get_bgp_neighbors", []
    if lldp:
        return "get_lldp_neighbors", lldp
    return "get_bgp_neighbors", []


@dataclass
class ResultadoRotas:
    outcome: str
    duration_ms: int
    source: str = "get_route_to"
    sanitized_error: str | None = None
    driver: str | None = None
    routes: list[dict[str, Any]] | None = None
    observed_fingerprint: str | None = None


@dataclass
class ResultadoVizinhos:
    outcome: str
    duration_ms: int
    source: str = "get_bgp_neighbors"
    sanitized_error: str | None = None
    driver: str | None = None
    neighbors: list[dict[str, Any]] | None = None
    observed_fingerprint: str | None = None


def coletar_rotas(
    host: str,
    port: int,
    platform_id: str,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    prefixo: str,
    abrir: Any = abrir_napalm,
    observar: Any = obter_chave_remota,
    gravar: Any = gravar_known_hosts,
) -> ResultadoRotas:
    canonico = prefixo_ipv4(prefixo)
    if canonico is None:
        return ResultadoRotas(
            outcome="capacidade_nao_suportada",
            duration_ms=0,
            sanitized_error="capacidade_nao_suportada",
        )
    sessao = executar(
        host, port, platform_id, auth_method, secret, known_fingerprint, timeout_ms,
        lambda driver: normalizar_rotas(
            driver.get_route_to(destination=canonico, protocol="", longer=False),
        ),
        abrir, observar, gravar,
    )
    return ResultadoRotas(
        outcome=sessao.outcome,
        duration_ms=sessao.duration_ms,
        sanitized_error=sessao.sanitized_error,
        driver=sessao.driver_nome,
        routes=sessao.payload,
        observed_fingerprint=sessao.observed_fingerprint,
    )


def coletar_vizinhos(
    host: str,
    port: int,
    platform_id: str,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    timeout_ms: int,
    abrir: Any = abrir_napalm,
    observar: Any = obter_chave_remota,
    gravar: Any = gravar_known_hosts,
) -> ResultadoVizinhos:
    sessao = executar(
        host, port, platform_id, auth_method, secret, known_fingerprint, timeout_ms,
        lambda driver: ler_vizinhos(driver),
        abrir, observar, gravar,
    )
    origem = "get_bgp_neighbors"
    vizinhos: list[dict[str, Any]] | None = None
    if isinstance(sessao.payload, tuple) and len(sessao.payload) == 2:
        origem = sessao.payload[0] if isinstance(sessao.payload[0], str) else origem
        vizinhos = sessao.payload[1] if isinstance(sessao.payload[1], list) else None
    return ResultadoVizinhos(
        outcome=sessao.outcome,
        duration_ms=sessao.duration_ms,
        source=origem,
        sanitized_error=sessao.sanitized_error,
        driver=sessao.driver_nome,
        neighbors=vizinhos,
        observed_fingerprint=sessao.observed_fingerprint,
    )
