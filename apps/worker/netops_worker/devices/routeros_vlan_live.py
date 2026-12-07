"""Pré/pós-checagem live RouterOS bridge-vlan — somente GET (W4-C / D-C-05 A).

Não persiste inventário. Não muta equipamento. Fail-closed.
Códigos alinhados a ADR-0038 / contrato técnico 0045.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Literal

import httpx

from netops_worker.devices.routeros import _fingerprint_tls

Phase = Literal["pre", "post"]

VLAN_ID_MIN = 3000
VLAN_ID_MAX = 3010


@dataclass(frozen=True)
class ParamsBridgeVlan:
    bridge: str
    vlan_id: int
    state: Literal["present", "absent"]
    tagged: tuple[str, ...]
    untagged: tuple[str, ...]
    name: str | None = None
    comment: str | None = None


@dataclass(frozen=True)
class ResultadoLive:
    ok: bool
    codigo: str | None
    phase: Phase
    summary: dict[str, Any]
    duration_ms: int


def parse_params(raw: dict[str, Any]) -> ParamsBridgeVlan | str:
    """Retorna ParamsBridgeVlan ou código de falha estrutural."""
    bridge = raw.get("bridge")
    if not isinstance(bridge, str) or not bridge.strip():
        return "routeros_bridge_ausente"
    vlan_id = raw.get("vlan_id")
    if not isinstance(vlan_id, int) or isinstance(vlan_id, bool):
        return "parametro_invalido_lab_routeros_vlan"
    if vlan_id < VLAN_ID_MIN or vlan_id > VLAN_ID_MAX:
        return "routeros_vlan_id_invalido"
    state = raw.get("state")
    if state not in ("present", "absent"):
        return "parametro_invalido_lab_routeros_vlan"
    tagged_raw = raw.get("tagged")
    untagged_raw = raw.get("untagged")
    if tagged_raw is None:
        tagged_list: list[str] = []
    elif isinstance(tagged_raw, list) and all(isinstance(x, str) for x in tagged_raw):
        tagged_list = list(tagged_raw)
    else:
        return "parametro_invalido_lab_routeros_vlan"
    if untagged_raw is None:
        untagged_list: list[str] = []
    elif isinstance(untagged_raw, list) and all(isinstance(x, str) for x in untagged_raw):
        untagged_list = list(untagged_raw)
    else:
        return "parametro_invalido_lab_routeros_vlan"
    if state == "present" and len(tagged_list) < 1:
        return "parametro_invalido_lab_routeros_vlan"
    name = raw.get("name")
    if name is not None and (not isinstance(name, str) or not name.strip()):
        return "parametro_invalido_lab_routeros_vlan"
    if state == "present" and not name:
        return "parametro_invalido_lab_routeros_vlan"
    comment = raw.get("comment")
    if comment is not None and not isinstance(comment, str):
        return "parametro_invalido_lab_routeros_vlan"
    return ParamsBridgeVlan(
        bridge=bridge.strip(),
        vlan_id=vlan_id,
        state=state,
        tagged=tuple(tagged_list),
        untagged=tuple(untagged_list),
        name=name.strip() if isinstance(name, str) else None,
        comment=comment if isinstance(comment, str) else None,
    )


def _nome_bridge(item: dict[str, Any]) -> str | None:
    n = item.get("name") or item.get("bridge")
    return str(n).strip() if n is not None else None


def _vlan_id_de(item: dict[str, Any]) -> int | None:
    raw = item.get("vlan-ids") if "vlan-ids" in item else item.get("vlan_ids")
    if raw is None:
        raw = item.get("vlan_id")
    try:
        return int(str(raw).strip())
    except (TypeError, ValueError):
        return None


def _lista_ifaces(valor: object) -> list[str]:
    if valor is None:
        return []
    if isinstance(valor, str):
        return [p.strip() for p in valor.split(",") if p.strip()]
    if isinstance(valor, list):
        out: list[str] = []
        for x in valor:
            if isinstance(x, str) and x.strip():
                out.append(x.strip())
        return out
    return []


def _sets_iguais(a: list[str] | tuple[str, ...], b: list[str] | tuple[str, ...]) -> bool:
    return set(a) == set(b)


def avaliar_inventario(
    bridges: list[dict[str, Any]],
    ports: list[dict[str, Any]],
    vlans: list[dict[str, Any]],
    params: ParamsBridgeVlan,
    phase: Phase,
) -> tuple[bool, str | None, dict[str, Any]]:
    """Avalia snapshots GET — sem I/O. Retorna (ok, codigo, summary)."""
    summary: dict[str, Any] = {
        "bridge": params.bridge,
        "vlan_id": params.vlan_id,
        "bridge_present": False,
        "vlan_entry_count": 0,
    }

    bridge_ok = any(_nome_bridge(b) == params.bridge for b in bridges)
    summary["bridge_present"] = bridge_ok
    if not bridge_ok:
        return False, "routeros_bridge_ausente", summary

    ports_na_bridge = {
        str(p.get("interface") or "").strip()
        for p in ports
        if str(p.get("bridge") or "").strip() == params.bridge
        and str(p.get("interface") or "").strip()
    }

    for iface in (*params.tagged, *params.untagged):
        if iface not in ports_na_bridge:
            # Distingue: iface existe em outra bridge vs ausente no inventário de portas.
            em_outra = any(
                str(p.get("interface") or "").strip() == iface
                and str(p.get("bridge") or "").strip() != params.bridge
                for p in ports
            )
            codigo = "interface_fora_da_bridge" if em_outra else "routeros_interface_ausente"
            return False, codigo, summary

    matches = [
        v
        for v in vlans
        if str(v.get("bridge") or "").strip() == params.bridge
        and _vlan_id_de(v) == params.vlan_id
    ]
    summary["vlan_entry_count"] = len(matches)

    if len(matches) > 1:
        return False, "bridge_vlan_ambigua", summary

    if phase == "post":
        if params.state == "present":
            if len(matches) != 1:
                return False, "pos_checagem_divergente_routeros_vlan", summary
            atual = matches[0]
            if not _sets_iguais(_lista_ifaces(atual.get("tagged")), params.tagged):
                return False, "pos_checagem_divergente_routeros_vlan", summary
            if not _sets_iguais(_lista_ifaces(atual.get("untagged")), params.untagged):
                return False, "pos_checagem_divergente_routeros_vlan", summary
            return True, None, summary
        # absent
        if len(matches) != 0:
            return False, "pos_checagem_divergente_routeros_vlan", summary
        return True, None, summary

    # phase == pre
    if params.state == "present":
        if params.name:
            for v in vlans:
                comment = str(v.get("comment") or "")
                # Colisão de nome em outro vlan-id na mesma bridge.
                if (
                    str(v.get("bridge") or "").strip() == params.bridge
                    and _vlan_id_de(v) != params.vlan_id
                    and (comment == params.name or str(v.get("name") or "") == params.name)
                ):
                    return False, "nome_colisao", summary
        if len(matches) == 0:
            return True, None, summary
        atual = matches[0]
        tagged_ok = _sets_iguais(_lista_ifaces(atual.get("tagged")), params.tagged)
        untagged_ok = _sets_iguais(_lista_ifaces(atual.get("untagged")), params.untagged)
        if tagged_ok and untagged_ok:
            return True, None, summary  # idempotente
        return False, "routeros_vlan_conflito", summary

    # absent pre
    if len(matches) == 0:
        return True, None, summary  # idempotente
    atual = matches[0]
    existentes = set(_lista_ifaces(atual.get("tagged"))) | set(_lista_ifaces(atual.get("untagged")))
    pedidos = set(params.tagged) | set(params.untagged)
    if pedidos and not pedidos.issubset(existentes):
        # Pedido de absent com ifaces que não batem — não apagar VLAN compartilhada.
        return False, "routeros_vlan_conflito", summary
    extras = existentes - pedidos if pedidos else set()
    if pedidos and extras:
        return False, "routeros_vlan_conflito", summary
    return True, None, summary


def _as_list(corpo: object) -> list[dict[str, Any]]:
    if isinstance(corpo, list):
        return [x for x in corpo if isinstance(x, dict)]
    if isinstance(corpo, dict):
        return [corpo]
    return []


def _get_json(
    cliente: httpx.Client,
    base: str,
    path: str,
    auth: tuple[str, str],
) -> tuple[int, object]:
    r = cliente.get(f"{base}{path}", auth=auth)
    try:
        corpo: object = r.json()
    except Exception:  # noqa: BLE001
        corpo = None
    return r.status_code, corpo


def executar_live_precheck(
    *,
    host: str,
    port: int,
    auth_method: str,
    secret: dict[str, str],
    known_fingerprint: str | None,
    phase: Phase,
    params_raw: dict[str, Any],
    timeout_ms: int = 8_000,
    verify_tls: bool = False,
) -> ResultadoLive:
    """GETs transitórios + avaliação fail-closed. Nunca persiste."""
    inicio = time.monotonic()

    def falha(codigo: str, summary: dict[str, Any] | None = None) -> ResultadoLive:
        return ResultadoLive(
            ok=False,
            codigo=codigo,
            phase=phase,
            summary=summary or {},
            duration_ms=int((time.monotonic() - inicio) * 1000),
        )

    parsed = parse_params(params_raw)
    if isinstance(parsed, str):
        return falha(parsed)

    if auth_method != "https_basic":
        return falha("routeros_acesso_admin_falhou")

    username = secret.get("username", "")
    password = secret.get("password", "")
    if not username or not password:
        return falha("routeros_acesso_admin_falhou")

    fp = _fingerprint_tls(host, port)
    # Pin cadastrado e observação ausente ou diferente: não autenticar.
    # fingerprint_tls devolve None em timeout; o chamador tem de falhar fechado.
    if known_fingerprint and fp != known_fingerprint:
        return falha(
            "routeros_host_identity_divergente",
            {"bridge": parsed.bridge, "vlan_id": parsed.vlan_id, "host_identity_ok": False},
        )

    base = f"https://{host}:{port}"
    auth = (username, password)
    try:
        with httpx.Client(verify=verify_tls, timeout=timeout_ms / 1000) as cliente:  # noqa: S501
            st_res, _ = _get_json(cliente, base, "/rest/system/resource", auth)
            if st_res == 401 or st_res == 403:
                return falha("routeros_acesso_admin_falhou")
            if st_res != 200:
                return falha("routeros_acesso_admin_falhou")

            st_b, corpo_b = _get_json(cliente, base, "/rest/interface/bridge", auth)
            st_p, corpo_p = _get_json(cliente, base, "/rest/interface/bridge/port", auth)
            st_v, corpo_v = _get_json(
                cliente,
                base,
                f"/rest/interface/bridge/vlan?bridge={parsed.bridge}",
                auth,
            )
            if st_b != 200 or st_p != 200 or st_v != 200:
                return falha("routeros_acesso_admin_falhou")

            ok, codigo, summary = avaliar_inventario(
                _as_list(corpo_b),
                _as_list(corpo_p),
                _as_list(corpo_v),
                parsed,
                phase,
            )
            summary["host_identity_ok"] = not bool(known_fingerprint) or (
                fp is not None and fp == known_fingerprint
            )
            return ResultadoLive(
                ok=ok,
                codigo=codigo,
                phase=phase,
                summary=summary,
                duration_ms=int((time.monotonic() - inicio) * 1000),
            )
    except Exception:  # noqa: BLE001
        return falha("routeros_acesso_admin_falhou")
