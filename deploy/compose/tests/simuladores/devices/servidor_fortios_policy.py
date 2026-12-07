"""Simulador FortiOS `firewall_policy` + `firewall.address` — laboratório AWX.

Estende o padrão de `servidor_fortios.py` (mesmo estilo de dataclass de modo,
mesmo `http.server` minimalista) para os verbos CRUD de `firewall_policy` que
o piloto autoriza (ADR-0034 regra 4/5: **sem** `any/any/all` livre) e para
Address Object create/RO-check/delete com ownership (F2 simulador).

NÃO é equipamento real. HTTP simples, JSON, sem TLS (o simulador original com
TLS cobre o conector; aqui o objetivo é o pipeline AWX → playbook → alvo →
pós-check, não a superfície de conector). Compose: um serviço
`sim-fortios-policy` na mesma porta — address reutiliza o DNS/porta.

Contrato policy:
  GET  /health                              → {"status": "ok"}
  GET  /api/v2/cmdb/firewall/policy/<id>     → status leitura (pós-check)
  POST /api/v2/cmdb/firewall/policy          → cria policy tipada
  PUT  /api/v2/cmdb/firewall/policy/<id>      → atualiza/desabilita (rollback)

Contrato address (F2 · simulador only):
  POST   /api/v2/cmdb/firewall/address           → cria {name, subnet|ip, …}
  GET    /api/v2/cmdb/firewall/address/<name>    → 200 present / 404 absent
  DELETE /api/v2/cmdb/firewall/address/<name>    → só com ownership marker

Address: comment deve carregar marcador `netops-f2:<correlation>`. DELETE
exige o mesmo marcador no corpo (`comment` ou `netops_correlation`) e recusa
objetos sem ownership. DELETE também recusa (`409 address_vinculado_a_policy`)
se o nome estiver referenciado por policy no store — cenário negativo de
laboratório; o playbook F2 address_object **não** cria essa associação
(sem attach policy/NAT/rota/intf/VDOM/user/cert).

Policy tipada obrigatória: `srcintf`, `dstintf`, `srcaddr`, `dstaddr`,
`service`, `action`, `status`. Este simulador recusa (`422`) a combinação
`srcaddr=all` + `dstaddr=all` + `service=ALL`. Refs address←policy são
rastreadas só para o fail-closed do DELETE address (não expandem contrato
mutador F2).

Modos: `ok`, `fail` (500 em toda escrita), `partial` (200 sem aplicar — pós-check
404), `drift` (200 applied=True mas store sem ownership — pós-check diverge),
`forbidden` (403 em escrita address), `timeout` (atraso deliberado — cliente
deve falhar por tempo limite; sem mutação persistida), `tls_hi` (403
`tls_hi_bloqueada` em GET/POST/DELETE address — HI/TLS fail-closed),
`malformed` (HTTP 200 corpo não-JSON, sem persistir), `disconnect`
(corta o socket, sem persistir), `delete_error_absent` (DELETE 500 com
objeto já removido).

Token efêmero de teste — nunca é credencial real.
"""

from __future__ import annotations

import http.server
import json
import os
import re
import socket
import sys
import time
from dataclasses import dataclass, field

# Preferir token efêmero do Compose (AWX_LAB_SIM_TOKEN); fallback só para
# execução local de smoke fora do Compose. Nunca é credencial real.
TOKEN_ESPERADO = os.environ.get(
    "AWX_LAB_SIM_TOKEN",
    "token-fortios-policy-teste",  # noqa: S105 — simulado de teste
)

# Atraso padrão do modo `timeout` — maior que o timeout típico de smoke (5s).
TIMEOUT_DEMORA_S = float(os.environ.get("FORTIOS_POLICY_TIMEOUT_DEMORA_S", "8.0"))

_CAMPOS_OBRIGATORIOS = ("srcintf", "dstintf", "srcaddr", "dstaddr", "service", "action")
_OWNERSHIP_PREFIX = "netops-f2:"
# Fronteira dos dois lados, o mesmo conjunto de token de comentarioTemMarcadorExato.
# Sem a esquerda, xnetops-f2:ab.cd casa ab.cd e o POST grava applied.
_OWNERSHIP_RE = re.compile(
    r"(?<![A-Za-z0-9._-])netops-f2:([A-Za-z0-9._-]{1,64})(?![A-Za-z0-9._-])"
)


@dataclass(frozen=True)
class ModoFortiosPolicy:
    nome: str
    porta: int
    exige_token: bool = True
    # Segundos a dormir antes de responder (modo timeout / hang simulado).
    atraso_s: float = 0.0


@dataclass
class _EstadoPolicies:
    # policyid (str) -> corpo da policy
    policies: dict[str, dict[str, object]] = field(default_factory=dict)
    # name (str) -> corpo do address object
    addresses: dict[str, dict[str, object]] = field(default_factory=dict)
    # name -> policyids que referenciam o address (fail-closed no DELETE)
    address_policy_refs: dict[str, set[str]] = field(default_factory=dict)


_ADDR_REF_IGNORADOS = frozenset({"all", "ALL", "any", "ANY", ""})


def _nome_addr(item: object) -> str | None:
    if isinstance(item, str):
        return item
    if isinstance(item, dict):
        for chave in ("name", "q_origin_key"):
            nome = item.get(chave)
            if isinstance(nome, str) and nome:
                return nome
    return None


def _addr_ilegivel(valor: object) -> bool:
    if valor is None:
        return True
    itens = valor if isinstance(valor, list) else [valor]
    if not itens:
        return True
    for item in itens:
        if item is None or (isinstance(item, str) and not item):
            return True
        if isinstance(item, str):
            continue
        if isinstance(item, dict) and _nome_addr(item) is not None:
            continue
        return True
    return False


def _nomes_addr_policy(corpo: dict[str, object]) -> list[str]:
    nomes: list[str] = []
    for campo in ("srcaddr", "dstaddr"):
        valor = corpo.get(campo)
        itens = valor if isinstance(valor, list) else [valor]
        for item in itens:
            nome = _nome_addr(item)
            if nome is not None and nome not in _ADDR_REF_IGNORADOS:
                nomes.append(nome)
    return nomes


def _remover_refs_policy(estado: _EstadoPolicies, policyid: str) -> None:
    vazios: list[str] = []
    for nome, refs in estado.address_policy_refs.items():
        refs.discard(policyid)
        if not refs:
            vazios.append(nome)
    for nome in vazios:
        del estado.address_policy_refs[nome]


def _proximo_policyid(estado: _EstadoPolicies) -> str:
    n = 1
    while str(n) in estado.policies:
        n += 1
    return str(n)


def _registrar_refs_policy(
    estado: _EstadoPolicies,
    policyid: str,
    corpo: dict[str, object],
) -> None:
    _remover_refs_policy(estado, policyid)
    for nome in _nomes_addr_policy(corpo):
        estado.address_policy_refs.setdefault(nome, set()).add(policyid)


def _tokens_item(item: object) -> list[str]:
    if isinstance(item, str):
        return [item] if item else []
    if isinstance(item, dict):
        tokens: list[str] = []
        for chave in ("name", "q_origin_key"):
            nome = item.get(chave)
            if isinstance(nome, str) and nome:
                tokens.append(nome)
        return tokens
    return []


def _so_curinga(valor: object, aceitos: frozenset[str]) -> bool:
    itens = valor if isinstance(valor, list) else [valor]
    if isinstance(valor, list) and not valor:
        return False
    tokens: list[str] = []
    for item in itens:
        tokens.extend(_tokens_item(item))
    if not tokens:
        return False
    return any(nome in aceitos for nome in tokens)


def _any_any_all(corpo: dict[str, object]) -> bool:
    # O curinga no meio da lista ainda é any/any/ALL. ["all", "addr-a"]
    # não pode gravar o que "all" sozinho recusa.
    return (
        _so_curinga(corpo.get("srcaddr"), frozenset({"all"}))
        and _so_curinga(corpo.get("dstaddr"), frozenset({"all"}))
        and _so_curinga(corpo.get("service"), frozenset({"ALL"}))
    )


def _extrair_ownership(texto: object) -> str | None:
    if not isinstance(texto, str) or not texto:
        return None
    m = _OWNERSHIP_RE.search(texto)
    return m.group(1) if m else None


def _ownership_do_registro(registro: dict[str, object]) -> str | None:
    return _extrair_ownership(registro.get("comment", ""))


def _ownership_do_pedido(corpo: dict[str, object] | None) -> str | None:
    if not corpo:
        return None
    direto = corpo.get("netops_correlation")
    if isinstance(direto, str) and direto.strip():
        # Aceita só o token sanitizado ou o marcador completo.
        if direto.startswith(_OWNERSHIP_PREFIX):
            return _extrair_ownership(direto)
        if re.fullmatch(r"[A-Za-z0-9._-]{1,64}", direto.strip()):
            return direto.strip()
        return None
    return _extrair_ownership(corpo.get("comment", ""))


class _Handler(http.server.BaseHTTPRequestHandler):
    modo: ModoFortiosPolicy
    estado: _EstadoPolicies

    def log_message(self, *_args: object) -> None:
        return

    def _responder(self, status: int, corpo: dict[str, object]) -> None:
        dados = json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _responder_bruto(self, status: int, dados: bytes) -> None:
        """Corpo não-JSON. O cliente deve falhar fechado ao parsear."""
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _cortar_conexao(self) -> None:
        """Perda de conectividade simulada: sem corpo e sem mutação."""
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.close_connection = True

    def _falha_transporte_address(self) -> bool:
        """Modos que não entregam JSON utilizável. Não alteram o store."""
        if self.modo.nome == "malformed":
            self._responder_bruto(200, b"<<<not-json")
            return True
        if self.modo.nome == "disconnect":
            self._cortar_conexao()
            return True
        return False

    def _autenticado(self) -> bool:
        if not self.modo.exige_token:
            return True
        auth = self.headers.get("authorization", "")
        return auth == f"Bearer {TOKEN_ESPERADO}"

    def _aplicar_atraso_se_timeout(self) -> None:
        """Modo timeout: atrasa resposta (cliente deve estourar). Sem mutação."""
        atraso = self.modo.atraso_s
        if self.modo.nome == "timeout" and atraso <= 0:
            atraso = TIMEOUT_DEMORA_S
        if atraso > 0:
            time.sleep(atraso)

    def _ler_corpo(self) -> dict[str, object] | None:
        tamanho = int(self.headers.get("content-length", "0") or "0")
        bruto = self.rfile.read(tamanho) if tamanho else b"{}"
        try:
            return json.loads(bruto or b"{}")
        except json.JSONDecodeError:
            return None

    def _tls_hi_bloqueada(self) -> bool:
        """Modo tls_hi: simula HI/TLS fail-closed sem mutar store."""
        return self.modo.nome == "tls_hi"

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._responder(200, {"status": "ok"})
            return
        self._aplicar_atraso_se_timeout()
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        prefixo_policy = "/api/v2/cmdb/firewall/policy/"
        if self.path.startswith(prefixo_policy):
            policyid = self.path[len(prefixo_policy) :]
            atual = self.estado.policies.get(policyid)
            if not atual:
                self._responder(404, {"detail": "policy_nao_encontrada", "policyid": policyid})
                return
            self._responder(200, {"results": [{"policyid": policyid, **atual}]})
            return
        prefixo_addr = "/api/v2/cmdb/firewall/address/"
        if self.path.startswith(prefixo_addr):
            if self._tls_hi_bloqueada():
                self._responder(403, {"detail": "tls_hi_bloqueada"})
                return
            if self._falha_transporte_address():
                return
            nome = self.path[len(prefixo_addr) :]
            if not nome or "/" in nome:
                self._responder(404, {"detail": "rota desconhecida"})
                return
            atual = self.estado.addresses.get(nome)
            if not atual:
                self._responder(404, {"detail": "address_nao_encontrado", "name": nome})
                return
            self._responder(200, {"results": [{"name": nome, **atual}]})
            return
        self._responder(404, {"detail": "rota desconhecida"})

    def do_POST(self) -> None:  # noqa: N802
        self._aplicar_atraso_se_timeout()
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        if self.path == "/api/v2/cmdb/firewall/address":
            self._post_address()
            return
        if self.path != "/api/v2/cmdb/firewall/policy":
            self._responder(404, {"detail": "rota desconhecida"})
            return
        corpo = self._ler_corpo()
        if corpo is None:
            self._responder(400, {"detail": "corpo_invalido"})
            return
        faltantes = [c for c in _CAMPOS_OBRIGATORIOS if c not in corpo]
        if faltantes:
            self._responder(422, {"detail": "campos_obrigatorios_ausentes", "campos": faltantes})
            return
        if _any_any_all(corpo):
            self._responder(422, {"detail": "any_any_all_recusado"})
            return
        if _addr_ilegivel(corpo.get("srcaddr")) or _addr_ilegivel(corpo.get("dstaddr")):
            self._responder(422, {"detail": "address_ref_ilegivel"})
            return

        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_simulada_fortios"})
            return
        if self.modo.nome == "timeout":
            # Resposta tardia sem persistir — pós-atraso ainda fail-closed.
            self._responder(504, {"detail": "timeout_simulado_fortios", "applied": False})
            return

        informado = corpo.get("policyid")
        policyid = str(informado) if informado else _proximo_policyid(self.estado)
        registro = {**corpo, "status": corpo.get("status", "enable")}

        if self.modo.nome == "partial":
            self._responder(200, {"policyid": policyid, **registro, "applied": False})
            return

        self.estado.policies[policyid] = registro
        _registrar_refs_policy(self.estado, policyid, registro)
        self._responder(200, {"policyid": policyid, **registro, "applied": True})

    def _post_address(self) -> None:
        if self._tls_hi_bloqueada():
            self._responder(403, {"detail": "tls_hi_bloqueada"})
            return
        corpo = self._ler_corpo()
        if corpo is None:
            self._responder(400, {"detail": "corpo_invalido"})
            return
        nome = corpo.get("name")
        if not isinstance(nome, str) or not nome.strip():
            self._responder(422, {"detail": "campos_obrigatorios_ausentes", "campos": ["name"]})
            return
        subnet = corpo.get("subnet")
        ip = corpo.get("ip")
        if not subnet and not ip:
            self._responder(
                422,
                {"detail": "campos_obrigatorios_ausentes", "campos": ["subnet|ip"]},
            )
            return
        comment = corpo.get("comment", "")
        if not isinstance(comment, str):
            comment = ""
        if _ownership_do_registro({"comment": comment}) is None:
            self._responder(422, {"detail": "ownership_marker_obrigatorio"})
            return

        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_simulada_fortios"})
            return
        if self.modo.nome == "forbidden":
            self._responder(403, {"detail": "sem_permissao_escrita_address"})
            return
        if self.modo.nome == "timeout":
            # Já dormiu em do_POST; não persiste objeto.
            self._responder(504, {"detail": "timeout_simulado_fortios", "applied": False})
            return
        if self._falha_transporte_address():
            return

        chave = nome.strip()
        pedido_own = _ownership_do_registro({"comment": comment})
        existente = self.estado.addresses.get(chave)
        if existente is not None:
            obj_own = _ownership_do_registro(existente)
            if obj_own is None or obj_own != pedido_own:
                self._responder(
                    409,
                    {
                        "detail": "address_ownership_conflict",
                        "name": chave,
                    },
                )
                return
            # Idempotente: mesmo nome + ownership → sucesso sem reescrever.
            self._responder(200, {**existente, "applied": True, "idempotent": True})
            return

        registro: dict[str, object] = {
            "name": chave,
            "type": corpo.get("type", "ipmask"),
            "subnet": subnet if subnet else f"{ip} 255.255.255.255",
            "comment": comment,
        }
        if ip and not subnet:
            registro["ip"] = ip

        if self.modo.nome == "partial":
            self._responder(200, {**registro, "applied": False})
            return

        if self.modo.nome == "drift":
            # Mentira applied=True na resposta; store sem ownership → pós-check diverge.
            corrupto = {
                **registro,
                "comment": "sim-drift-sem-ownership",
                "subnet": "203.0.113.254 255.255.255.255",
            }
            self.estado.addresses[chave] = corrupto
            self._responder(200, {**registro, "applied": True, "drift": True})
            return

        self.estado.addresses[chave] = registro
        self._responder(200, {**registro, "applied": True})

    def do_PUT(self) -> None:  # noqa: N802
        self._aplicar_atraso_se_timeout()
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        prefixo = "/api/v2/cmdb/firewall/policy/"
        if not self.path.startswith(prefixo):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        policyid = self.path[len(prefixo) :]
        corpo = self._ler_corpo()
        if corpo is None:
            self._responder(400, {"detail": "corpo_invalido"})
            return

        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_simulada_fortios"})
            return
        if self.modo.nome == "timeout":
            self._responder(504, {"detail": "timeout_simulado_fortios", "applied": False})
            return

        atual = self.estado.policies.get(policyid)
        if not atual:
            self._responder(404, {"detail": "policy_nao_encontrada", "policyid": policyid})
            return

        proposto = {**atual, **corpo}
        if _any_any_all(proposto):
            self._responder(422, {"detail": "any_any_all_recusado"})
            return
        if _addr_ilegivel(proposto.get("srcaddr")) or _addr_ilegivel(proposto.get("dstaddr")):
            self._responder(422, {"detail": "address_ref_ilegivel"})
            return

        if self.modo.nome == "partial":
            self._responder(200, {"policyid": policyid, **atual, "applied": False})
            return

        atual.update(corpo)
        self.estado.policies[policyid] = atual
        _registrar_refs_policy(self.estado, policyid, atual)
        self._responder(200, {"policyid": policyid, **atual, "applied": True})

    def do_DELETE(self) -> None:  # noqa: N802
        self._aplicar_atraso_se_timeout()
        if not self._autenticado():
            self._responder(401, {"detail": "token inválido"})
            return
        prefixo_addr = "/api/v2/cmdb/firewall/address/"
        if not self.path.startswith(prefixo_addr):
            self._responder(404, {"detail": "rota desconhecida"})
            return
        if self._tls_hi_bloqueada():
            self._responder(403, {"detail": "tls_hi_bloqueada"})
            return
        nome = self.path[len(prefixo_addr) :]
        if not nome or "/" in nome:
            self._responder(404, {"detail": "rota desconhecida"})
            return

        corpo = self._ler_corpo()
        if corpo is None:
            self._responder(400, {"detail": "corpo_invalido"})
            return

        if self.modo.nome == "fail":
            self._responder(500, {"detail": "falha_simulada_fortios"})
            return
        if self.modo.nome == "timeout":
            self._responder(504, {"detail": "timeout_simulado_fortios", "applied": False})
            return
        if self._falha_transporte_address():
            return

        pedido_own = _ownership_do_pedido(corpo)
        if pedido_own is None:
            self._responder(403, {"detail": "ownership_marker_ausente_no_pedido"})
            return

        atual = self.estado.addresses.get(nome)
        if not atual:
            # Idempotente: ausente após checagem de ownership no pedido.
            self._responder(200, {"name": nome, "deleted": False, "absent": True})
            return

        obj_own = _ownership_do_registro(atual)
        if obj_own is None:
            self._responder(403, {"detail": "address_sem_ownership_marker"})
            return
        if obj_own != pedido_own:
            self._responder(403, {"detail": "ownership_marker_divergente"})
            return

        refs = self.estado.address_policy_refs.get(nome)
        if refs:
            self._responder(
                409,
                {
                    "detail": "address_vinculado_a_policy",
                    "name": nome,
                    "policyids": sorted(refs),
                },
            )
            return

        if self.modo.nome == "partial" or self.modo.nome == "drift":
            # Rollback mente sucesso parcial / drift — objeto residual (cleanup).
            self._responder(200, {"name": nome, **atual, "applied": False, "deleted": False})
            return

        del self.estado.addresses[nome]
        if self.modo.nome == "delete_error_absent":
            # HTTP de erro, store já sem o objeto — a pós-condição RO manda.
            self._responder(
                500,
                {"detail": "delete_erro_pos_condicao_ausente", "name": nome, "deleted": False},
            )
            return
        self._responder(200, {"name": nome, "deleted": True, "applied": True})


def iniciar(modo: ModoFortiosPolicy) -> None:
    estado = _EstadoPolicies()
    handler = type("H", (_Handler,), {"modo": modo, "estado": estado})
    servidor = http.server.ThreadingHTTPServer(("0.0.0.0", modo.porta), handler)  # noqa: S104
    print(f"fortios-policy-{modo.nome} :{modo.porta}", flush=True)
    servidor.serve_forever()


def main() -> int:
    modo_nome = sys.argv[1] if len(sys.argv) > 1 else "ok"
    porta = int(sys.argv[2]) if len(sys.argv) > 2 else 8480
    modos = {
        "ok": ModoFortiosPolicy("ok", porta),
        "fail": ModoFortiosPolicy("fail", porta),
        "partial": ModoFortiosPolicy("partial", porta),
        "drift": ModoFortiosPolicy("drift", porta),
        "forbidden": ModoFortiosPolicy("forbidden", porta),
        "timeout": ModoFortiosPolicy("timeout", porta, atraso_s=TIMEOUT_DEMORA_S),
        "tls_hi": ModoFortiosPolicy("tls_hi", porta),
        "malformed": ModoFortiosPolicy("malformed", porta),
        "disconnect": ModoFortiosPolicy("disconnect", porta),
        "delete_error_absent": ModoFortiosPolicy("delete_error_absent", porta),
    }
    modo = modos.get(modo_nome, modos["ok"])
    iniciar(modo)
    return 0


if __name__ == "__main__":
    sys.exit(main())
