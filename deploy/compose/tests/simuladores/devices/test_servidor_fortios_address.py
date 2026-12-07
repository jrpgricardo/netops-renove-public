"""Smoke tests — address object endpoints do simulador FortiOS policy (F2).

Cenários (SIMULATION ONLY — sem `.86`):
  create idempotente · conflito nome · ownership incorreto ·
  objeto vinculado policy · rollback objeto ausente · timeout ·
  401/403 · TLS/HI bloqueada · VDOM N/A · cleanup após erro.
"""

from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

_DEVICES = Path(__file__).resolve().parent
if str(_DEVICES) not in sys.path:
    sys.path.insert(0, str(_DEVICES))

import servidor_fortios_policy as sim  # noqa: E402

TOKEN = sim.TOKEN_ESPERADO
CORR = "corr-lab-f2-001"
MARKER = f"netops-f2:{CORR}"


def _req(
    method: str,
    url: str,
    body: dict[str, object] | None = None,
    *,
    auth: bool = True,
    timeout: float = 5.0,
) -> tuple[int, object]:
    data = None if body is None else json.dumps(body).encode()
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if auth:
        headers["Authorization"] = f"Bearer {TOKEN}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode()
        try:
            parsed: object = json.loads(raw)
        except json.JSONDecodeError:
            parsed = raw
        return exc.code, parsed


def _cliente_estourou(req: urllib.request.Request, *, timeout: float = 0.4) -> bool:
    try:
        with urllib.request.urlopen(req, timeout=timeout):
            return False
    except TimeoutError:
        return True
    except urllib.error.URLError as exc:
        cause = exc.reason if hasattr(exc, "reason") else exc
        return isinstance(cause, TimeoutError) or "timed out" in str(cause).lower()


def _servidor(
    modo_nome: str = "ok",
    *,
    atraso_s: float = 0.0,
    estado: sim._EstadoPolicies | None = None,
) -> tuple[ThreadingHTTPServer, str, sim._EstadoPolicies, threading.Thread]:
    modo = sim.ModoFortiosPolicy(nome=modo_nome, porta=0, atraso_s=atraso_s)
    store = estado if estado is not None else sim._EstadoPolicies()

    class H(sim._Handler):
        pass

    H.modo = modo
    H.estado = store
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
    porta = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{porta}", store, thread


def test_address_create_get_delete_ownership() -> None:
    httpd, base, _estado, thread = _servidor()
    try:
        status, health = _req("GET", f"{base}/health", auth=False)
        assert status == 200
        assert health == {"status": "ok"}

        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "addr-lab-1",
                "subnet": "10.99.1.0 255.255.255.0",
                "comment": f"lab {MARKER}",
            },
        )
        assert status == 200
        assert created["applied"] is True
        assert MARKER in str(created["comment"])

        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/addr-lab-1")
        assert status == 200
        assert got["results"][0]["name"] == "addr-lab-1"

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/addr-lab-1",
            {},
        )
        assert status == 403
        assert denied["detail"] == "ownership_marker_ausente_no_pedido"

        status, wrong = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/addr-lab-1",
            {"netops_correlation": "outro-token"},
        )
        assert status == 403
        assert wrong["detail"] == "ownership_marker_divergente"

        status, deleted = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/addr-lab-1",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 200
        assert deleted["deleted"] is True

        status, absent = _req("GET", f"{base}/api/v2/cmdb/firewall/address/addr-lab-1")
        assert status == 404

        # Idempotente: já ausente, ownership no pedido → 200 absent
        status, again = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/addr-lab-1",
            {"netops_correlation": CORR},
        )
        assert status == 200
        assert again.get("absent") is True
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_canonical_create_present_rollback_absent() -> None:
    """Fluxo canônico FR-AO-03: create → RO present → rollback → RO absent."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-canonical-3mais1"
    try:
        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.40 255.255.255.255",
                "comment": f"lab {MARKER}",
            },
        )
        assert status == 200
        assert created["applied"] is True
        assert nome in estado.addresses

        status, present = _req("GET", f"{base}/api/v2/cmdb/firewall/address/{nome}")
        assert status == 200
        assert present["results"][0]["name"] == nome
        assert MARKER in str(present["results"][0]["comment"])

        status, rb = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 200
        assert rb.get("deleted") is True

        status, absent = _req("GET", f"{base}/api/v2/cmdb/firewall/address/{nome}")
        assert status == 404
        assert nome not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_rejects_create_without_ownership_and_unmarked_delete() -> None:
    httpd, base, estado, thread = _servidor()
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {"name": "orphan", "ip": "10.99.2.1", "comment": "sem marker"},
        )
        assert status == 422

        # Objeto sem marker no store — DELETE deve recusar (nunca apaga).
        estado.addresses["orphan"] = {
            "name": "orphan",
            "type": "ipmask",
            "subnet": "10.99.2.1 255.255.255.255",
            "comment": "sem marker",
        }
        status, body = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/orphan",
            {"netops_correlation": CORR},
        )
        assert status == 403
        assert body["detail"] == "address_sem_ownership_marker"
        assert "orphan" in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_partial_mode_does_not_persist() -> None:
    httpd, base, estado, thread = _servidor("partial")
    try:
        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {"name": "partial-miss", "subnet": "10.1.0.0 255.255.255.0", "comment": MARKER},
        )
        assert status == 200
        assert created["applied"] is False
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/partial-miss")
        assert status == 404
        assert "partial-miss" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_drift_mode_persists_without_ownership() -> None:
    """Modo drift: resposta applied=True; GET presente sem ownership → pós-check diverge."""
    httpd, base, estado, thread = _servidor("drift")
    nome = "netops-lab-drift"
    try:
        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.90 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        assert created["applied"] is True
        assert created.get("drift") is True
        assert MARKER in str(created["comment"])

        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/{nome}")
        assert status == 200
        comment = str(got["results"][0].get("comment", ""))
        assert MARKER not in comment
        assert "sim-drift-sem-ownership" in comment
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_auth_fail_401_without_token() -> None:
    httpd, base, _estado, thread = _servidor()
    try:
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-x",
                "subnet": "203.0.113.1 255.255.255.255",
                "comment": MARKER,
            },
            auth=False,
        )
        assert status == 401
        assert isinstance(body, dict)
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_fail_mode_returns_500_on_write() -> None:
    httpd, base, estado, thread = _servidor("fail")
    try:
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-fail",
                "subnet": "203.0.113.2 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 500
        assert body["detail"] == "falha_simulada_fortios"
        assert "netops-lab-fail" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_fail_mode_returns_500_on_delete() -> None:
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-fail-rb"] = {
        "name": "netops-lab-fail-rb",
        "type": "ipmask",
        "subnet": "203.0.113.3 255.255.255.255",
        "comment": MARKER,
    }
    httpd, base, store, thread = _servidor("fail", estado=estado)
    try:
        status, body = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-fail-rb",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 500
        assert body["detail"] == "falha_simulada_fortios"
        assert "netops-lab-fail-rb" in store.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_create_keeps_ownership_on_repeat_post() -> None:
    httpd, base, _estado, thread = _servidor()
    try:
        payload = {
            "name": "netops-lab-idem",
            "type": "ipmask",
            "subnet": "203.0.113.50 255.255.255.255",
            "comment": f"lab {MARKER}",
        }
        status, first = _req("POST", f"{base}/api/v2/cmdb/firewall/address", payload)
        assert status == 200
        assert first["applied"] is True
        status, second = _req("POST", f"{base}/api/v2/cmdb/firewall/address", payload)
        assert status == 200
        assert second.get("idempotent") is True
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/netops-lab-idem")
        assert status == 200
        assert MARKER in str(got["results"][0].get("comment", ""))
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_create_conflict_when_ownership_diverges() -> None:
    httpd, base, _estado, thread = _servidor()
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-conflict",
                "subnet": "203.0.113.60 255.255.255.255",
                "comment": f"lab {MARKER}",
            },
        )
        assert status == 200
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-conflict",
                "subnet": "203.0.113.61 255.255.255.255",
                "comment": "lab netops-f2:outro-corr",
            },
        )
        assert status == 409
        assert body["detail"] == "address_ownership_conflict"
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_forbidden_mode_returns_403() -> None:
    httpd, base, estado, thread = _servidor("forbidden")
    try:
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-forbid",
                "subnet": "203.0.113.70 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 403
        assert body["detail"] == "sem_permissao_escrita_address"
        assert "netops-lab-forbid" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_rollback_fail_partial_leaves_object() -> None:
    """Modo partial: DELETE responde sem apagar — pós-check ainda presente (fail-closed)."""
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-rb"] = {
        "name": "netops-lab-rb",
        "type": "ipmask",
        "subnet": "203.0.113.80 255.255.255.255",
        "comment": MARKER,
    }
    httpd, base, store, thread = _servidor("partial", estado=estado)
    try:
        status, body = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-rb",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 200
        assert body.get("deleted") is False
        assert "netops-lab-rb" in store.addresses
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/netops-lab-rb")
        assert status == 200
        assert MARKER in str(got["results"][0].get("comment", ""))
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_cleanup_residual_after_drift_create() -> None:
    """Drift create deixa residual sem ownership — DELETE recusa; cleanup incompleto."""
    httpd, base, estado, thread = _servidor("drift")
    nome = "netops-lab-cleanup-residual"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.91 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        assert nome in estado.addresses

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 403
        assert denied["detail"] == "address_sem_ownership_marker"
        assert nome in estado.addresses  # residual — cleanup obrigatório
        assert len(estado.addresses) == 1
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_vdom_field_ignored_not_persisted_as_scope() -> None:
    """VDOM N/A no path address_object: corpo sem vdom; simulador não exige VDOM."""
    httpd, base, _estado, thread = _servidor()
    try:
        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-novdom",
                "subnet": "192.0.2.10 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        assert "vdom" not in created
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/netops-lab-novdom")
        assert status == 200
        assert "vdom" not in got["results"][0]
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_timeout_mode_client_times_out_without_persist() -> None:
    """Modo timeout POST: atraso deliberado → cliente estoura; store permanece vazio."""
    httpd, base, estado, thread = _servidor("timeout", atraso_s=2.0)
    try:
        data = json.dumps(
            {
                "name": "netops-lab-hang",
                "subnet": "203.0.113.99 255.255.255.255",
                "comment": MARKER,
            }
        ).encode()
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {TOKEN}",
        }
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address",
            data=data,
            headers=headers,
            method="POST",
        )
        assert _cliente_estourou(req), "cliente deve estourar timeout contra modo hang"
        assert "netops-lab-hang" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_timeout_on_delete_leaves_object() -> None:
    """Timeout no rollback DELETE: cliente estoura; objeto residual permanece."""
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-hang-rb"] = {
        "name": "netops-lab-hang-rb",
        "type": "ipmask",
        "subnet": "203.0.113.100 255.255.255.255",
        "comment": MARKER,
    }
    httpd, base, store, thread = _servidor("timeout", atraso_s=2.0, estado=estado)
    try:
        data = json.dumps({"comment": MARKER, "netops_correlation": CORR}).encode()
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {TOKEN}",
        }
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-hang-rb",
            data=data,
            headers=headers,
            method="DELETE",
        )
        assert _cliente_estourou(req)
        assert "netops-lab-hang-rb" in store.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_timeout_on_get_present_check() -> None:
    """Timeout no GET present: cliente estoura (pós-check RO hang)."""
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-hang-get"] = {
        "name": "netops-lab-hang-get",
        "type": "ipmask",
        "subnet": "203.0.113.101 255.255.255.255",
        "comment": MARKER,
    }
    httpd, base, store, thread = _servidor("timeout", atraso_s=2.0, estado=estado)
    try:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-hang-get",
            headers=headers,
            method="GET",
        )
        assert _cliente_estourou(req)
        assert "netops-lab-hang-get" in store.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_name_conflict_unmarked_existing() -> None:
    """Conflito de nome: objeto pré-existente sem ownership → 409."""
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-name-clash"] = {
        "name": "netops-lab-name-clash",
        "type": "ipmask",
        "subnet": "203.0.113.200 255.255.255.255",
        "comment": "objeto-legado-sem-marker",
    }
    httpd, base, store, thread = _servidor(estado=estado)
    try:
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-name-clash",
                "subnet": "203.0.113.201 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 409
        assert body["detail"] == "address_ownership_conflict"
        assert store.addresses["netops-lab-name-clash"]["comment"] == (
            "objeto-legado-sem-marker"
        )
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_delete_blocked_when_vinculado_a_policy() -> None:
    """Objeto vinculado a policy: DELETE fail-closed 409; objeto permanece."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-bound-pol"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.210 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200

        status, pol = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "42",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert pol["applied"] is True
        assert nome in estado.address_policy_refs
        assert "42" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert "42" in denied["policyids"]
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_put_any_any_all_nao_apaga_referencia() -> None:
    """PUT any/any/ALL não grava a policy nem libera o DELETE do address."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-put-any"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.211 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, pol = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "7",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert pol["applied"] is True

        status, denied = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/7",
            {"srcaddr": "all", "dstaddr": "all", "service": "ALL"},
        )
        assert status == 422
        assert denied["detail"] == "any_any_all_recusado"
        assert estado.policies["7"]["srcaddr"] == nome

        status, still = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert still["detail"] == "address_vinculado_a_policy"
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_any_any_all_em_lista_nao_grava() -> None:
    """Lista com o mesmo token any/any/ALL também é 422 e não solta o address."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-put-any-lista"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.212 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "8",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200

        status, denied = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/8",
            {"srcaddr": "all", "dstaddr": "all", "service": ["ALL"]},
        )
        assert status == 422
        assert denied["detail"] == "any_any_all_recusado"
        assert estado.policies["8"]["srcaddr"] == nome

        status, criado = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "9",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": ["all"],
                "dstaddr": ["all"],
                "service": "ALL",
                "action": "accept",
            },
        )
        assert status == 422
        assert criado["detail"] == "any_any_all_recusado"
        assert "9" not in estado.policies

        status, still = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert still["detail"] == "address_vinculado_a_policy"
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_any_any_all_lista_mista_nao_grava() -> None:
    """Lista que mistura all com outro nome continua any/any/ALL e não grava."""
    httpd, base, estado, thread = _servidor()
    nome = "addr-a"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.219 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, criada = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "14",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert criada["applied"] is True

        status, recusado = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "15",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": ["all", nome],
                "dstaddr": "all",
                "service": "ALL",
                "action": "accept",
            },
        )
        assert status == 422
        assert recusado["detail"] == "any_any_all_recusado"
        assert "15" not in estado.policies

        status, put = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/14",
            {"srcaddr": ["all", nome], "dstaddr": "all", "service": "ALL"},
        )
        assert status == 422
        assert put["detail"] == "any_any_all_recusado"
        assert estado.policies["14"]["srcaddr"] == nome
        assert nome in estado.address_policy_refs
        assert "14" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_curinga_em_q_origin_key_nao_grava() -> None:
    """q_origin_key curinga conta mesmo quando name é outro token."""
    httpd, base, estado, thread = _servidor()
    nome = "addr-a"
    campos = {
        "srcintf": "port1",
        "dstintf": "port2",
        "action": "accept",
    }
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.220 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, criada = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "16",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                **campos,
            },
        )
        assert status == 200
        assert criada["applied"] is True

        status, recusado = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "17",
                "srcaddr": "all",
                "dstaddr": "all",
                "service": {"name": "HTTPS", "q_origin_key": "ALL"},
                **campos,
            },
        )
        assert status == 422
        assert recusado["detail"] == "any_any_all_recusado"
        assert "17" not in estado.policies

        status, put = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/16",
            {"srcaddr": {"name": nome, "q_origin_key": "all"}, "dstaddr": "all", "service": "ALL"},
        )
        assert status == 422
        assert put["detail"] == "any_any_all_recusado"
        assert estado.policies["16"]["srcaddr"] == nome
        assert "16" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_all_ao_lado_de_item_sem_token_nao_grava() -> None:
    """Item sem token não esconde o ALL do serviço. POST e PUT não gravam."""
    httpd, base, estado, thread = _servidor()
    nome = "addr-a"
    campos = {
        "srcintf": "port1",
        "dstintf": "port2",
        "action": "accept",
    }
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.221 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, criada = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "18",
                "srcaddr": nome,
                "dstaddr": "all",
                "service": "HTTPS",
                **campos,
            },
        )
        assert status == 200
        assert criada["applied"] is True

        for service in (["ALL", ""], [{}, {"name": "ALL"}]):
            status, recusado = _req(
                "POST",
                f"{base}/api/v2/cmdb/firewall/policy",
                {
                    "policyid": "19",
                    "srcaddr": "all",
                    "dstaddr": "all",
                    "service": service,
                    **campos,
                },
            )
            assert status == 422
            assert recusado["detail"] == "any_any_all_recusado"
            assert "19" not in estado.policies

        status, put = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/18",
            {"srcaddr": "all", "dstaddr": "all", "service": ["ALL", ""]},
        )
        assert status == 422
        assert put["detail"] == "any_any_all_recusado"
        assert estado.policies["18"]["service"] == "HTTPS"
        assert estado.policies["18"]["srcaddr"] == nome
        assert "18" in estado.address_policy_refs[nome]
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_srcaddr_objeto_bloqueia_delete_do_address() -> None:
    """srcaddr como {name} conta referência. DELETE do address fica 409."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-obj"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.213 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, pol = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "11",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": [{"name": nome}],
                "dstaddr": "HTTPS-dst",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert pol["applied"] is True
        assert nome in estado.address_policy_refs
        assert "11" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_put_q_origin_key_mantem_referencia() -> None:
    """PUT com q_origin_key não apaga a referência. DELETE do address fica 409."""
    httpd, base, estado, thread = _servidor()
    nome = "netops-lab-gap"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.214 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, pol = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "12",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": [{"name": nome}],
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert pol["applied"] is True

        status, atualizado = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/12",
            {"srcaddr": [{"q_origin_key": nome}]},
        )
        assert status == 200
        assert atualizado["applied"] is True
        assert nome in estado.address_policy_refs
        assert "12" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_put_srcaddr_null_nao_apaga_referencia() -> None:
    """PUT com srcaddr ou dstaddr null não grava nem solta a referência."""
    httpd, base, estado, thread = _servidor()
    nome = "srv"
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.215 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, pol = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {
                "policyid": "7",
                "srcintf": "port1",
                "dstintf": "port2",
                "srcaddr": [{"name": nome}],
                "dstaddr": "all",
                "service": "HTTPS",
                "action": "accept",
            },
        )
        assert status == 200
        assert pol["applied"] is True

        status, recusado = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/7",
            {"srcaddr": None},
        )
        assert status == 422
        assert recusado["detail"] == "address_ref_ilegivel"
        assert estado.policies["7"]["srcaddr"] == [{"name": nome}]
        assert nome in estado.address_policy_refs
        assert "7" in estado.address_policy_refs[nome]

        status, recusado_dst = _req(
            "PUT",
            f"{base}/api/v2/cmdb/firewall/policy/7",
            {"dstaddr": None},
        )
        assert status == 422
        assert recusado_dst["detail"] == "address_ref_ilegivel"
        assert "7" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_post_srcaddr_null_nao_regrava() -> None:
    """Segundo POST com srcaddr ou dstaddr null não regrava nem solta a referência."""
    httpd, base, estado, thread = _servidor()
    nome = "srv"
    policy = {
        "policyid": "7",
        "srcintf": "port1",
        "dstintf": "port2",
        "srcaddr": [{"name": nome}],
        "dstaddr": "all",
        "service": "HTTPS",
        "action": "accept",
    }
    try:
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": nome,
                "subnet": "203.0.113.216 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        status, pol = _req("POST", f"{base}/api/v2/cmdb/firewall/policy", policy)
        assert status == 200
        assert pol["applied"] is True

        status, recusado = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {**policy, "srcaddr": None},
        )
        assert status == 422
        assert recusado["detail"] == "address_ref_ilegivel"
        assert estado.policies["7"]["srcaddr"] == [{"name": nome}]
        assert nome in estado.address_policy_refs
        assert "7" in estado.address_policy_refs[nome]

        status, recusado_dst = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {**policy, "dstaddr": None},
        )
        assert status == 422
        assert recusado_dst["detail"] == "address_ref_ilegivel"
        assert "7" in estado.address_policy_refs[nome]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{nome}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert nome in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_policy_post_sem_id_nao_sobrescreve_policy_existente() -> None:
    """POST sem policyid usa o menor id livre e não regrava uma policy já citada."""
    httpd, base, estado, thread = _servidor()
    addr_a = "addr-a"
    addr_b = "addr-b"
    campos = {
        "srcintf": "port1",
        "dstintf": "port2",
        "dstaddr": "all",
        "service": "HTTPS",
        "action": "accept",
    }
    try:
        for nome, subnet in ((addr_a, "203.0.113.217"), (addr_b, "203.0.113.218")):
            status, _ = _req(
                "POST",
                f"{base}/api/v2/cmdb/firewall/address",
                {
                    "name": nome,
                    "subnet": f"{subnet} 255.255.255.255",
                    "comment": MARKER,
                },
            )
            assert status == 200
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {"policyid": "1", "srcaddr": addr_a, **campos},
        )
        assert status == 200
        status, _ = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {"policyid": "3", "srcaddr": addr_a, **campos},
        )
        assert status == 200
        assert estado.address_policy_refs[addr_a] == {"1", "3"}

        status, criada = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/policy",
            {"srcaddr": addr_b, **campos},
        )
        assert status == 200
        assert criada["policyid"] == "2"
        assert criada["applied"] is True
        assert estado.policies["3"]["srcaddr"] == addr_a
        assert estado.address_policy_refs[addr_a] == {"1", "3"}
        assert "2" in estado.address_policy_refs[addr_b]

        status, denied = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/{addr_a}",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 409
        assert denied["detail"] == "address_vinculado_a_policy"
        assert addr_a in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_rollback_absent_idempotent() -> None:
    """Rollback objeto ausente: DELETE com ownership → 200 absent (idempotente)."""
    httpd, base, _estado, thread = _servidor()
    try:
        status, body = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-never-existed",
            {"netops_correlation": CORR},
        )
        assert status == 200
        assert body.get("absent") is True
        assert body.get("deleted") is False
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_auth_403_forbidden_and_401_wrong_token() -> None:
    """401 token inválido · 403 modo forbidden — sem persistência."""
    httpd, base, estado, thread = _servidor("forbidden")
    try:
        # Token errado → 401 (antes do modo forbidden)
        data = json.dumps(
            {
                "name": "netops-lab-auth",
                "subnet": "203.0.113.220 255.255.255.255",
                "comment": MARKER,
            }
        ).encode()
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address",
            data=data,
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer token-errado",
            },
            method="POST",
        )
        try:
            urllib.request.urlopen(req, timeout=5)
            raise AssertionError("esperava 401")
        except urllib.error.HTTPError as exc:
            assert exc.code == 401

        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-auth",
                "subnet": "203.0.113.220 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 403
        assert body["detail"] == "sem_permissao_escrita_address"
        assert "netops-lab-auth" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_tls_hi_bloqueada_sem_mutacao() -> None:
    """TLS/HI bloqueada: GET/POST/DELETE address → 403; store intacto."""
    estado = sim._EstadoPolicies()
    estado.addresses["netops-lab-hi"] = {
        "name": "netops-lab-hi",
        "type": "ipmask",
        "subnet": "203.0.113.230 255.255.255.255",
        "comment": MARKER,
    }
    httpd, base, store, thread = _servidor("tls_hi", estado=estado)
    try:
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/netops-lab-hi")
        assert status == 403
        assert got["detail"] == "tls_hi_bloqueada"

        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-hi-new",
                "subnet": "203.0.113.231 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 403
        assert created["detail"] == "tls_hi_bloqueada"
        assert "netops-lab-hi-new" not in store.addresses

        status, deleted = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-hi",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 403
        assert deleted["detail"] == "tls_hi_bloqueada"
        assert "netops-lab-hi" in store.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_cleanup_after_fail_create_leaves_store_empty() -> None:
    """Cleanup após erro: fail create → store vazio; residual de tags é governança."""
    httpd, base, estado, thread = _servidor("fail")
    try:
        status, body = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-fail-cleanup",
                "subnet": "203.0.113.240 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 500
        assert body["detail"] == "falha_simulada_fortios"
        assert len(estado.addresses) == 0
        assert len(estado.address_policy_refs) == 0
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_malformed_nao_persiste() -> None:
    """HTTP 200 com corpo não-JSON não cria objeto."""
    httpd, base, estado, thread = _servidor("malformed")
    try:
        data = json.dumps(
            {
                "name": "netops-lab-malformed",
                "subnet": "203.0.113.50 255.255.255.255",
                "comment": MARKER,
            }
        ).encode()
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address",
            data=data,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {TOKEN}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=2) as resp:
            status = resp.status
            bruto = resp.read()
        assert status == 200
        assert bruto == b"<<<not-json"
        assert "netops-lab-malformed" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_address_disconnect_nao_persiste() -> None:
    """Corte de conexão no POST não persiste o objeto."""
    httpd, base, estado, thread = _servidor("disconnect")
    try:
        data = json.dumps(
            {
                "name": "netops-lab-disconnect",
                "subnet": "203.0.113.50 255.255.255.255",
                "comment": MARKER,
            }
        ).encode()
        req = urllib.request.Request(
            f"{base}/api/v2/cmdb/firewall/address",
            data=data,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {TOKEN}",
            },
            method="POST",
        )
        with _EsperaUrlError():
            urllib.request.urlopen(req, timeout=2)
        assert "netops-lab-disconnect" not in estado.addresses
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


class _EsperaUrlError:
    def __enter__(self) -> None:
        return None

    def __exit__(self, exc_type: object, exc: object, tb: object) -> bool:
        if exc_type is None:
            raise AssertionError("esperava URLError")
        return isinstance(exc, (urllib.error.URLError, ConnectionError))


def test_address_delete_erro_com_ro_ausente() -> None:
    """DELETE devolve 500 e o GET seguinte é 404."""
    httpd, base, estado, thread = _servidor("delete_error_absent")
    try:
        status, created = _req(
            "POST",
            f"{base}/api/v2/cmdb/firewall/address",
            {
                "name": "netops-lab-del-err",
                "subnet": "203.0.113.50 255.255.255.255",
                "comment": MARKER,
            },
        )
        assert status == 200
        assert created["applied"] is True
        status, deleted = _req(
            "DELETE",
            f"{base}/api/v2/cmdb/firewall/address/netops-lab-del-err",
            {"comment": MARKER, "netops_correlation": CORR},
        )
        assert status == 500
        assert deleted["detail"] == "delete_erro_pos_condicao_ausente"
        assert "netops-lab-del-err" not in estado.addresses
        status, got = _req("GET", f"{base}/api/v2/cmdb/firewall/address/netops-lab-del-err")
        assert status == 404
        assert got["detail"] == "address_nao_encontrado"
    finally:
        httpd.shutdown()
        thread.join(timeout=5)


def test_ownership_preserva_ponto_e_recusa_token_longo() -> None:
    assert sim._extrair_ownership("netops-f2:ab.cd") == "ab.cd"
    assert sim._extrair_ownership("netops-f2:ab.ef") == "ab.ef"
    assert sim._extrair_ownership("netops-f2:ab.cd") != sim._extrair_ownership("netops-f2:ab.ef")
    assert sim._extrair_ownership("netops-f2:" + ("a" * 65)) is None
    assert sim._extrair_ownership("xnetops-f2:ab.cd") is None
    assert sim._extrair_ownership("1netops-f2:ab.cd") is None
    assert sim._extrair_ownership(" lab netops-f2:ab.cd ") == "ab.cd"
    assert sim._ownership_do_pedido({"netops_correlation": "ab.cd"}) == "ab.cd"
    assert sim._ownership_do_pedido({"netops_correlation": "a" * 65}) is None

