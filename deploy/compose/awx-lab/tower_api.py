#!/usr/bin/env python3
"""Controlador de laboratório — subset Tower API v2 (ADR-0033).

NÃO é AWX upstream nem AAP. Endpoints mínimos para o piloto NetOps:
  GET  /api/v2/ping/
  GET  /api/v2/job_templates/<id>/
  POST /api/v2/job_templates/<id>/launch/
  GET  /api/v2/jobs/<id>/          (opcional, diagnóstico)

`credential_injection` vive só em memória / tmpfs `/tmp` durante o job e
nunca é ecoado em logs, respostas HTTP ou artifacts (ADR-0035 / SR-113).
"""

from __future__ import annotations

import json
import os
import re
import ssl
import subprocess
import tempfile
import threading
import time
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

VERSION = "0.1.0-lab"
PLAYBOOKS_DIR = Path(os.environ.get("AWX_LAB_PLAYBOOKS_DIR", "/app/playbooks"))
INVENTORY = os.environ.get("AWX_LAB_INVENTORY", "/app/inventory/lab.ini")
API_TOKEN = os.environ.get("AWX_LAB_API_TOKEN", "")
LISTEN_PORT = int(os.environ.get("AWX_LAB_API_PORT", "8080"))
CALLBACK_URL = os.environ.get("NETOPS_CALLBACK_URL", "").strip()
# PKI cliente (folha awx-lab) — montada RO pelo Compose Rede-A / T1043.
CLIENT_CERT = os.environ.get("AWX_LAB_CLIENT_CERT", "/etc/netops/pki/awx-lab.crt")
CLIENT_KEY = os.environ.get("AWX_LAB_CLIENT_KEY", "/etc/netops/pki/awx-lab.key")
CLIENT_CA = os.environ.get("AWX_LAB_CLIENT_CA", "/etc/netops/pki/ca.crt")

# Templates homologados (ADR-0034). IDs = nomes de catálogo NetOps.
TEMPLATES: dict[str, dict[str, str]] = {
    "lab-iosxe-vlan": {
        "name": "lab-iosxe-vlan",
        "playbook": "lab_iosxe_vlan.yml",
        "description": "Cisco IOS-XE VLAN (laboratório)",
    },
    "lab-fortios-fw-policy": {
        "name": "lab-fortios-fw-policy",
        "playbook": "lab_fortios_fw_policy.yml",
        "description": "FortiOS firewall_policy tipada (laboratório)",
    },
    "lab-iosxe-vlan-rollback": {
        "name": "lab-iosxe-vlan-rollback",
        "playbook": "rollback_iosxe_vlan.yml",
        "description": "Rollback catalogado IOS-XE VLAN",
    },
    "lab-fortios-fw-policy-rollback": {
        "name": "lab-fortios-fw-policy-rollback",
        "playbook": "rollback_fortios_fw_policy.yml",
        "description": "Rollback catalogado FortiOS firewall_policy",
    },
    "lab-fortios-address-object": {
        "name": "lab-fortios-address-object",
        "playbook": "lab_fortios_address_object.yml",
        "description": "FortiOS firewall.address object (simulador F2)",
    },
    "lab-fortios-address-object-rollback": {
        "name": "lab-fortios-address-object-rollback",
        "playbook": "rollback_fortios_address_object.yml",
        "description": "Rollback catalogado FortiOS firewall.address",
    },
    "lab-fortios-address-object-hw": {
        "name": "lab-fortios-address-object-hw",
        "playbook": "lab_fortios_address_object_hw.yml",
        "description": (
            "FortiOS firewall.address HW HTTPS:443 (F2 SC-FTG-W; "
            "extra_vars.target; sessão + WRITE obrigatórios)"
        ),
    },
    "lab-fortios-address-object-hw-rollback": {
        "name": "lab-fortios-address-object-hw-rollback",
        "playbook": "rollback_fortios_address_object_hw.yml",
        "description": "Rollback catalogado FortiOS firewall.address HW (ownership)",
    },
    "lab-routeros-vlan": {
        "name": "lab-routeros-vlan",
        "playbook": "lab_routeros_bridge_vlan.yml",
        "description": "RouterOS bridge-vlan lab (simulador; D-7-05 B)",
    },
    "lab-routeros-vlan-rollback": {
        "name": "lab-routeros-vlan-rollback",
        "playbook": "rollback_routeros_bridge_vlan.yml",
        "description": "Rollback catalogado RouterOS bridge-vlan",
    },
    "lab-routeros-vlan-hw": {
        "name": "lab-routeros-vlan-hw",
        "playbook": "lab_routeros_bridge_vlan_hw.yml",
        "description": "RouterOS bridge-vlan HW HTTPS:443 (T1271; extra_vars.target)",
    },
    "lab-routeros-vlan-hw-rollback": {
        "name": "lab-routeros-vlan-hw-rollback",
        "playbook": "rollback_routeros_bridge_vlan_hw.yml",
        "description": "Rollback catalogado RouterOS bridge-vlan HW",
    },
    "lab-cml-iosxe-vlan": {
        "name": "lab-cml-iosxe-vlan",
        "playbook": "lab_cml_iosxe_vlan.yml",
        "description": "CML IOS-XE VLAN HW SSH (F2; extra_vars.target; faixa 3100–3110)",
    },
    "lab-cml-iosxe-vlan-rollback": {
        "name": "lab-cml-iosxe-vlan-rollback",
        "playbook": "rollback_cml_iosxe_vlan.yml",
        "description": "Rollback catalogado CML IOS-XE VLAN HW",
    },
}

_SECRET_RE = re.compile(
    r"(?i)(password|secret|token|private_key|credential_injection)\s*[:=]\s*\S+"
)

_jobs: dict[str, dict[str, Any]] = {}
_jobs_lock = threading.Lock()
_job_seq = 0
_job_seq_lock = threading.Lock()


def _novo_job_id() -> str:
    global _job_seq
    with _job_seq_lock:
        _job_seq += 1
        return str(_job_seq)


def _redact(texto: str) -> str:
    return _SECRET_RE.sub(r"\1=[REDACTED]", texto)


def _log(msg: str) -> None:
    print(_redact(msg), flush=True)


def _json_response(handler: BaseHTTPRequestHandler, status: int, corpo: Any) -> None:
    dados = json.dumps(corpo).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(dados)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(dados)


def _autenticado(handler: BaseHTTPRequestHandler) -> bool:
    if not API_TOKEN:
        return False
    auth = handler.headers.get("Authorization", "")
    return auth == f"Bearer {API_TOKEN}"


def _ler_json(handler: BaseHTTPRequestHandler) -> dict[str, Any]:
    tamanho = int(handler.headers.get("Content-Length", "0") or "0")
    bruto = handler.rfile.read(tamanho) if tamanho else b"{}"
    try:
        data = json.loads(bruto.decode() or "{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _status_ansible(
    rc: int,
    stderr: str = "",
    stdout: str = "",
    *,
    rollback: bool = False,
) -> str:
    if rollback:
        return "rollback_concluido" if rc == 0 else "rollback_falhou"
    if rc == 0:
        return "sucesso"
    blob = f"{stderr}\n{stdout}".lower()
    if "pos_checagem" in blob:
        return "pos_checagem_falhou"
    return "falhou"


def _callback_best_effort(job: dict[str, Any]) -> None:
    """Pós-job: callback mTLS + claim (T1043 · Opção A / Rede-A).

    Claim veio no launch (`callback_claim`) e vive só na memória do job —
    nunca logada. Sem org_id no corpo (ADR-0030). HTTPS exige cert cliente.
    """
    if not CALLBACK_URL:
        return
    execution_id = job.get("execution_id")
    claim = job.get("callback_claim")
    if not execution_id or not isinstance(claim, str) or not claim:
        _log(f"callback omitido job={job['id']} motivo=claim_ou_execution_ausente")
        return
    corpo = {
        "execution_id": execution_id,
        "awx_job_id": str(job["id"]),
        "status": job["netops_status"],
    }
    parsed = urlparse(CALLBACK_URL)
    if parsed.scheme != "https":
        _log(f"callback recusado job={job['id']} motivo=callback_exige_https")
        return
    if not (Path(CLIENT_CERT).is_file() and Path(CLIENT_KEY).is_file() and Path(CLIENT_CA).is_file()):
        _log(f"callback recusado job={job['id']} motivo=pki_cliente_ausente")
        return
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.load_verify_locations(cafile=CLIENT_CA)
        ctx.load_cert_chain(certfile=CLIENT_CERT, keyfile=CLIENT_KEY)
        host = parsed.hostname or ""
        port = parsed.port or 443
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"
        conn = HTTPSConnection(host, port=port, context=ctx, timeout=10)
        conn.request(
            "POST",
            path,
            body=json.dumps(corpo).encode(),
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "x-service-claim": claim,
            },
        )
        resp = conn.getresponse()
        _log(f"callback status={resp.status} job={job['id']}")
        resp.read()
        conn.close()
    except (URLError, TimeoutError, OSError, ssl.SSLError) as exc:
        _log(f"callback falhou job={job['id']} motivo={type(exc).__name__}")


def _executar_job(
    job_id: str,
    playbook: Path,
    extra_vars: dict[str, Any],
    credential_injection: dict[str, Any] | None,
    limit: str | None,
) -> None:
    """Roda ansible-playbook; credential_injection só no arquivo tmpfs."""
    with _jobs_lock:
        job = _jobs[job_id]
        job["status"] = "running"
        job["started"] = time.time()

    # Junta extra_vars + injeção efêmera num único YAML/JSON em /tmp.
    vars_efemeras: dict[str, Any] = dict(extra_vars)
    if credential_injection:
        vars_efemeras["credential_injection"] = credential_injection

    vars_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            suffix=".json",
            prefix=f"awxlab-vars-{job_id}-",
            dir="/tmp",
            delete=False,
        ) as fh:
            json.dump(vars_efemeras, fh)
            vars_path = fh.name

        cmd = [
            "ansible-playbook",
            "-i",
            INVENTORY,
            str(playbook),
            "-e",
            f"@{vars_path}",
        ]
        if limit:
            cmd.extend(["--limit", limit])

        _log(f"job={job_id} playbook={playbook.name} start")
        proc = subprocess.run(  # noqa: S603 — binário fixo do lab
            cmd,
            capture_output=True,
            text=True,
            timeout=300,
            env={**os.environ, "HOME": "/tmp", "ANSIBLE_LOCAL_TEMP": "/tmp/.ansible/tmp"},
            check=False,
        )
        stdout = _redact(proc.stdout or "")
        stderr = _redact(proc.stderr or "")
        rollback = extra_vars.get("rollback") is True
        netops_status = _status_ansible(
            proc.returncode, stderr=stderr, stdout=stdout, rollback=rollback,
        )

        with _jobs_lock:
            job = _jobs[job_id]
            job["status"] = "successful" if proc.returncode == 0 else "failed"
            job["netops_status"] = netops_status
            job["finished"] = time.time()
            job["stdout"] = stdout[-8000:]
            job["stderr"] = stderr[-4000:]
            job["rc"] = proc.returncode

        _log(f"job={job_id} finished rc={proc.returncode} status={netops_status}")
        _callback_best_effort(_jobs[job_id])
    except subprocess.TimeoutExpired:
        rollback = extra_vars.get("rollback") is True
        with _jobs_lock:
            job = _jobs[job_id]
            job["status"] = "failed"
            job["netops_status"] = "rollback_falhou" if rollback else "falhou"
            job["finished"] = time.time()
            job["stderr"] = "timeout"
        _log(f"job={job_id} timeout")
        _callback_best_effort(_jobs[job_id])
    except OSError as exc:
        rollback = extra_vars.get("rollback") is True
        with _jobs_lock:
            job = _jobs[job_id]
            job["status"] = "failed"
            job["netops_status"] = "rollback_falhou" if rollback else "falhou"
            job["finished"] = time.time()
            job["stderr"] = type(exc).__name__
        _log(f"job={job_id} erro={type(exc).__name__}")
        _callback_best_effort(_jobs[job_id])
    finally:
        if vars_path:
            try:
                os.unlink(vars_path)
            except OSError:
                pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: object) -> None:
        _log(f"http {self.command} {self.path} " + (fmt % args))

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.rstrip("/") + "/"

        if path == "/api/v2/ping/":
            # Ping pode ser autenticado; o cliente NetOps envia Bearer.
            if not _autenticado(self):
                _json_response(self, 401, {"detail": "nao_autorizado"})
                return
            _json_response(
                self,
                200,
                {
                    "ha": False,
                    "version": VERSION,
                    "active_node": "awx-lab-api",
                    "install_uuid": "netops-awx-lab-0.1.0",
                },
            )
            return

        if not _autenticado(self):
            _json_response(self, 401, {"detail": "nao_autorizado"})
            return

        m_tmpl = re.fullmatch(r"/api/v2/job_templates/([^/]+)/", path)
        if m_tmpl:
            tmpl_id = m_tmpl.group(1)
            tmpl = TEMPLATES.get(tmpl_id)
            if not tmpl:
                _json_response(self, 404, {"detail": "job_template_inexistente"})
                return
            _json_response(
                self,
                200,
                {
                    "id": tmpl_id,
                    "type": "job_template",
                    "name": tmpl["name"],
                    "description": tmpl["description"],
                    "playbook": tmpl["playbook"],
                },
            )
            return

        m_job = re.fullmatch(r"/api/v2/jobs/([^/]+)/", path)
        if m_job:
            job_id = m_job.group(1)
            with _jobs_lock:
                job = _jobs.get(job_id)
            if not job:
                _json_response(self, 404, {"detail": "job_inexistente"})
                return
            # Resposta sem eco de credential_injection / secrets.
            _json_response(
                self,
                200,
                {
                    "id": int(job_id) if job_id.isdigit() else job_id,
                    "status": job["status"],
                    "job_template": job["job_template_id"],
                    "started": job.get("started"),
                    "finished": job.get("finished"),
                    # Lab diagnostics (já redacted em _executar_job); sem secrets.
                    "rc": job.get("rc"),
                    "failed": job.get("status") == "failed",
                    "stdout": job.get("stdout") or "",
                    "stderr": job.get("stderr") or "",
                },
            )
            return

        _json_response(self, 404, {"detail": "rota_desconhecida"})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.rstrip("/") + "/"
        if not _autenticado(self):
            _json_response(self, 401, {"detail": "nao_autorizado"})
            return

        m_launch = re.fullmatch(r"/api/v2/job_templates/([^/]+)/launch/", path)
        if not m_launch:
            _json_response(self, 404, {"detail": "rota_desconhecida"})
            return

        tmpl_id = m_launch.group(1)
        tmpl = TEMPLATES.get(tmpl_id)
        if not tmpl:
            _json_response(self, 404, {"detail": "job_template_inexistente"})
            return

        corpo = _ler_json(self)
        extra_vars = corpo.get("extra_vars") or {}
        if not isinstance(extra_vars, dict):
            extra_vars = {}
        # Canal efêmero — extrair e NÃO misturar de volta na resposta.
        credential_injection = corpo.get("credential_injection")
        if credential_injection is not None and not isinstance(credential_injection, dict):
            credential_injection = None
        # Claim exclusiva de callback (Opção A) — só memória do job, nunca log.
        callback_claim = corpo.get("callback_claim")
        if not isinstance(callback_claim, str) or not callback_claim:
            callback_claim = None
        limit = corpo.get("limit") if isinstance(corpo.get("limit"), str) else None
        # execution_id opcional (extra_vars ou topo) para callback.
        execution_id = None
        if isinstance(extra_vars.get("execution_id"), str):
            execution_id = extra_vars["execution_id"]
        elif isinstance(corpo.get("execution_id"), str):
            execution_id = corpo["execution_id"]

        playbook = PLAYBOOKS_DIR / tmpl["playbook"]
        if not playbook.is_file():
            _json_response(self, 500, {"detail": "playbook_ausente"})
            return

        job_id = _novo_job_id()
        with _jobs_lock:
            _jobs[job_id] = {
                "id": job_id,
                "job_template_id": tmpl_id,
                "status": "pending",
                "netops_status": "em_execucao",
                "execution_id": execution_id,
                "callback_claim": callback_claim,
                "created": time.time(),
            }

        thread = threading.Thread(
            target=_executar_job,
            args=(job_id, playbook, extra_vars, credential_injection, limit),
            daemon=True,
        )
        thread.start()

        # Resposta Tower-like: id do job; sem eco do corpo de launch.
        _json_response(
            self,
            201,
            {
                "id": int(job_id),
                "job": int(job_id),
                "type": "job",
                "status": "pending",
            },
        )


def main() -> int:
    if not API_TOKEN:
        _log("FATAL: AWX_LAB_API_TOKEN ausente — falha fechada")
        return 2
    # Evita token trivial acidental em logs de startup.
    _log(f"awx-lab-api {VERSION} listen=:{LISTEN_PORT} token_len={len(API_TOKEN)}")
    _log(f"templates={','.join(sorted(TEMPLATES))} inventory={INVENTORY}")
    server = ThreadingHTTPServer(("0.0.0.0", LISTEN_PORT), Handler)  # noqa: S104
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        _log("shutdown")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
