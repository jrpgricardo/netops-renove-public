#!/usr/bin/env python3
"""Runner de validação ponta a ponta — reconciliação Nautobot (T533, Inc 3A).

Provisiona tenant de teste via psql, exercita a API web e verifica o simulador.
Invocado por `validar-reconciliacao-nautobot.sh` na VM Linux.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
import uuid

BASE_URL = os.environ.get("NETOPS_BASE_URL", "http://127.0.0.1:3000").rstrip("/")
COMPOSE_CMD = os.environ.get("NETOPS_COMPOSE_CMD", "docker compose")
NAUTOBOT_URL = os.environ.get("NETOPS_NAUTOBOT_URL", "https://172.31.241.1:18444")
SIM_STATS_URL = f"{NAUTOBOT_URL}/__stats"

ORG_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
ENV_ID = "bbbbbbbb-cccc-dddd-eeee-ffff00000001"
CONECTOR_ID = "cccccccc-dddd-eeee-ffff-000011112222"
CRED_ID = "dddddddd-eeee-ffff-0000-111122223333"
ENG_ID = "eeeeeeee-ffff-0000-1111-222233334444"
LEITOR_ID = "ffffffff-0000-1111-2222-333344445555"
ADMIN_ID = "11111111-2222-3333-4444-555566667777"

ENG_SESS = "12121212-3434-5656-7878-909090909090"
LEITOR_SESS = "23232323-4545-6767-8989-a0a0a0a0a0a0"

VAULT_PATH = f"org/{ORG_ID}/env/{ENV_ID}/credential/nautobot-validacao"
# Hash argon2id fixo — só para satisfazer NOT NULL; a validação usa sessão via psql.
HASH_PLACEHOLDER = (
    "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$"
    "Zt5oQ0vJ8DhxvC5N3B0kZ0M0z1Q1pQq3xL8pQqZ3xL8"
)


class FalhaValidacao(Exception):
    pass


def _compose(*args: str) -> str:
    cmd = [*COMPOSE_CMD.split(), *args]
    cwd = os.environ.get("NETOPS_COMPOSE_CWD")
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        check=False,
        cwd=cwd,
    )
    if proc.returncode != 0:
        raise FalhaValidacao(f"compose {' '.join(args)} falhou:\n{proc.stderr or proc.stdout}")
    return proc.stdout


def psql(sql: str) -> str:
    # Provisionamento administrativo — netops_admin (0018), não netops_owner (RLS).
    return _compose(
        "exec", "-T", "-e", f"PGPASSWORD={os.environ['NETOPS_ADMIN_PASSWORD']}",
        "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "netops_admin", "-d", "netops", "-c", sql,
    )


def psql_app(sql: str) -> str:
    """Consultas sob RLS — netops_app + set_config de escopo."""
    return _compose(
        "exec", "-T", "-e", f"PGPASSWORD={os.environ['APP_DB_PASSWORD']}",
        "postgres", "psql", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "netops_app", "-d", "netops", "-c", sql,
    )


def provisionar() -> tuple[str, str]:
    psql(f"""
    insert into organization (id, name, slug, timezone)
    values ('{ORG_ID}', 'Validacao Inc3A', 'validacao-inc3a', 'America/Sao_Paulo')
    on conflict (id) do nothing;
    insert into environment (id, org_id, name, slug, kind)
    values ('{ENV_ID}', '{ORG_ID}', 'Producao', 'producao', 'producao')
    on conflict (id) do nothing;
    insert into app_user (id, login, password_hash, status) values
      ('{ADMIN_ID}', 'admin@validacao-inc3a.test', '{HASH_PLACEHOLDER}', 'ativo'),
      ('{ENG_ID}', 'eng@validacao-inc3a.test', '{HASH_PLACEHOLDER}', 'ativo'),
      ('{LEITOR_ID}', 'leitor@validacao-inc3a.test', '{HASH_PLACEHOLDER}', 'ativo')
    on conflict (id) do update set status = 'ativo';
    insert into user_membership (org_id, environment_id, user_id, role) values
      ('{ORG_ID}', '{ENV_ID}', '{ADMIN_ID}', 'admin_plataforma'),
      ('{ORG_ID}', '{ENV_ID}', '{ENG_ID}', 'engenheiro'),
      ('{ORG_ID}', '{ENV_ID}', '{LEITOR_ID}', 'leitor')
    on conflict (org_id, environment_id, user_id) do update set role = excluded.role;
    insert into credential (id, org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version, status)
    values ('{CRED_ID}', '{ORG_ID}', '{ENV_ID}', 'nautobot-validacao', 'api_token',
            '{VAULT_PATH}', '{ADMIN_ID}', 1, 'ativa')
    on conflict (id) do update set vault_path = excluded.vault_path, vault_version = 1, status = 'ativa';
    insert into connector (id, org_id, environment_id, kind, base_url, credential_id, status)
    values ('{CONECTOR_ID}', '{ORG_ID}', '{ENV_ID}', 'nautobot', '{NAUTOBOT_URL}', '{CRED_ID}', 'ativo')
    on conflict (id) do update set base_url = excluded.base_url, credential_id = excluded.credential_id, status = 'ativo';
    insert into session (id, user_id, active_org_id, active_env_id, expires_at) values
      ('{ENG_SESS}', '{ENG_ID}', '{ORG_ID}', '{ENV_ID}', now() + interval '2 hours'),
      ('{LEITOR_SESS}', '{LEITOR_ID}', '{ORG_ID}', '{ENV_ID}', now() + interval '2 hours')
    on conflict (id) do update
      set user_id = excluded.user_id,
          active_org_id = excluded.active_org_id,
          active_env_id = excluded.active_env_id,
          expires_at = excluded.expires_at,
          revoked_at = null;
    """)
    gravar_segredo_cofre()
    return f"netops_session={ENG_SESS}", f"netops_session={LEITOR_SESS}"


def gravar_segredo_cofre() -> None:
    token = os.environ.get("BAO_ROOT_TOKEN") or os.environ.get("BAO_APP_TOKEN", "")
    if not token:
        raise FalhaValidacao("BAO_APP_TOKEN ou BAO_ROOT_TOKEN ausente")
    proc = subprocess.run(
        [
            *COMPOSE_CMD.split(),
            "exec",
            "-T",
            "-e",
            "BAO_ADDR=http://127.0.0.1:8200",
            "-e",
            f"BAO_TOKEN={token}",
            "openbao",
            "bao",
            "kv",
            "put",
            f"secret/{VAULT_PATH}",
            "token=token-do-simulado",
        ],
        capture_output=True,
        text=True,
        check=False,
        cwd=os.environ.get("NETOPS_COMPOSE_CWD"),
    )
    if proc.returncode != 0:
        raise FalhaValidacao(f"gravação no cofre falhou: {proc.stderr or proc.stdout}")


class ClienteHttp:
    def _request(
        self,
        metodo: str,
        rota: str,
        corpo: dict | None = None,
        cookie: str | None = None,
    ) -> tuple[int, dict | str]:
        url = f"{BASE_URL}{rota}"
        dados = None if corpo is None else json.dumps(corpo).encode()
        headers = {"content-type": "application/json"}
        if cookie:
            headers["cookie"] = cookie
        req = urllib.request.Request(url, data=dados, headers=headers, method=metodo)
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                texto = resp.read().decode()
                try:
                    return resp.status, json.loads(texto) if texto else {}
                except json.JSONDecodeError:
                    return resp.status, texto
        except urllib.error.HTTPError as err:
            texto = err.read().decode()
            try:
                return err.code, json.loads(texto) if texto else {}
            except json.JSONDecodeError:
                return err.code, texto

    def get(self, rota: str, cookie: str) -> tuple[int, dict]:
        status, corpo = self._request("GET", rota, cookie=cookie)
        return status, corpo if isinstance(corpo, dict) else {}

    def post(self, rota: str, cookie: str, corpo: dict | None = None) -> tuple[int, dict]:
        status, body = self._request("POST", rota, corpo=corpo, cookie=cookie)
        return status, body if isinstance(body, dict) else {}


def stats_simulador() -> dict[str, int]:
    ctx = __import__("ssl").create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = __import__("ssl").CERT_NONE
    req = urllib.request.Request(SIM_STATS_URL, method="GET")
    with urllib.request.urlopen(req, context=ctx, timeout=10) as resp:
        return json.loads(resp.read().decode())


def limpar_dados_sync() -> None:
    psql(f"""
      delete from reconciliation_candidate where org_id = '{ORG_ID}';
      delete from sync_conflict where org_id = '{ORG_ID}';
      delete from sync_run where org_id = '{ORG_ID}';
      delete from device where org_id = '{ORG_ID}';
    """)


def preparar_cenario_serial() -> None:
    psql(f"""
      insert into device (
        id, org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, serial_number, origin, inventory_state, validation_state
      ) values (
        '{uuid.uuid4()}', '{ORG_ID}', '{ENV_ID}', 'SW-Local-Serial', '10.88.0.1', 22,
        'cisco', 'ios-xe', 'DC-SP', 'ABC123', 'manual', 'pending_reconciliation', 'not_validated'
      );
    """)


def preparar_cenario_candidato() -> None:
    psql(f"""
      insert into device (
        id, org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        '{uuid.uuid4()}', '{ORG_ID}', '{ENV_ID}', 'SW-Local-Cand', '10.99.0.12', 22,
        'cisco', 'ios-xe', 'DC-SP', 'manual', 'pending_reconciliation', 'not_validated'
      );
    """)


def preparar_cenario_conflito() -> None:
    psql(f"""
      insert into device (
        id, org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state,
        nautobot_external_id, validation_state
      ) values (
        '{uuid.uuid4()}', '{ORG_ID}', '{ENV_ID}', 'Nome-Local-Conflito', '10.99.0.13', 22,
        'fortinet', 'fortios', 'DC-RJ', 'nautobot_import', 'reconciled',
        '33333333-4444-5555-6666-777777777777', 'not_validated'
      );
    """)


def main() -> int:
    falhas = 0

    def caso(nome: str) -> None:
        print(f"\n  · {nome}")

    def passou(msg: str) -> None:
        print(f"    PASSOU  {msg}")

    def falhou(msg: str) -> None:
        nonlocal falhas
        falhas += 1
        print(f"    FALHOU  {msg}")

    try:
        caso("provisionamento idempotente")
        cookie_eng, cookie_leitor = provisionar()
        passou("organização, conector, segredo e sessões")

        cliente = ClienteHttp()

        caso("RBAC — leitor sem connector.sync")
        st, _ = cliente.post(f"/api/connectors/{CONECTOR_ID}/sync", cookie_leitor)
        if st == 403:
            passou("sync negado para leitor")
        else:
            falhou(f"esperado 403; veio {st}")

        caso("RBAC — engenheiro com connector.sync")
        limpar_dados_sync()
        st, corpo = cliente.post(f"/api/connectors/{CONECTOR_ID}/sync", cookie_eng)
        if st == 200 and corpo.get("status") == "succeeded":
            passou(f"sync ok — importados={corpo.get('imported')}")
        else:
            falhou(f"sync falhou: {st} {corpo}")

        caso("importação canônica do inventário simulado")
        st, devs = cliente.get("/api/devices", cookie_eng)
        nomes = {d.get("name") for d in devs.get("devices", [])}
        if st == 200 and {"sw-core-01", "sw-borda-02", "fw-perimetro"} <= nomes:
            passou("três dispositivos importados do simulador")
        else:
            falhou(f"dispositivos inesperados: {nomes}")

        caso("match por serial — vínculo sem importar duplicata")
        limpar_dados_sync()
        preparar_cenario_serial()
        st, corpo = cliente.post(f"/api/connectors/{CONECTOR_ID}/sync", cookie_eng)
        if st == 200 and corpo.get("linked", 0) >= 1:
            passou("serial ABC123 vinculou dispositivo local sem duplicata")
        else:
            falhou(f"esperado linked>=1; veio {corpo}")

        caso("candidato IP+site sem vínculo automático")
        limpar_dados_sync()
        preparar_cenario_candidato()
        st, corpo = cliente.post(f"/api/connectors/{CONECTOR_ID}/sync", cookie_eng)
        st_c, cand = cliente.get("/api/reconciliation/candidates?status=pending", cookie_eng)
        tem = any(
            c.get("nautobotExternalId") == "22222222-3333-4444-5555-666666666666"
            for c in cand.get("items", [])
        )
        if st == 200 and corpo.get("candidates", 0) >= 1 and st_c == 200 and tem:
            passou("candidato IP+site pendente de confirmação humana")
        else:
            falhou(f"candidato ausente: sync={corpo} cand={cand}")

        caso("conflito estrutural em dispositivo vinculado")
        limpar_dados_sync()
        preparar_cenario_conflito()
        st, corpo = cliente.post(f"/api/connectors/{CONECTOR_ID}/sync", cookie_eng)
        if st == 200 and corpo.get("conflicts", 0) >= 1:
            passou("conflito de nome detectado")
        else:
            falhou(f"esperado conflicts>=1; veio {corpo}")

        caso("histórico por conector (T536)")
        st, hist = cliente.get(f"/api/connectors/{CONECTOR_ID}/sync?limit=5", cookie_eng)
        if st == 200 and hist.get("total", 0) >= 1 and hist.get("items"):
            passou(f"histórico paginado — total={hist.get('total')}")
        else:
            falhou(f"histórico inválido: {st} {hist}")

        caso("métricas em /api/availability sob sync.read (T535)")
        st, disp = cliente.get("/api/availability?dias=7", cookie_eng)
        rec = disp.get("reconciliation")
        if st == 200 and isinstance(rec, list) and len(rec) >= 1:
            passou("bloco reconciliation presente")
        else:
            falhou(f"reconciliation ausente: {st} keys={list(disp)[:8]}")

        caso("RLS — leitor de outra org não vê sync_run desta")
        org_b = "99999999-aaaa-bbbb-cccc-dddddddddddd"
        env_b = "88888888-bbbb-cccc-dddd-eeeeeeeeeeee"
        psql(f"""
          insert into organization (id, name, slug) values ('{org_b}', 'Outra Org', 'outra-org')
          on conflict do nothing;
          insert into environment (id, org_id, name, slug) values ('{env_b}', '{org_b}', 'prod', 'prod')
          on conflict do nothing;
        """)
        runs_a = psql_app(
            f"select set_config('app.current_org','{ORG_ID}',true);"
            f"select set_config('app.current_env','{ENV_ID}',true);"
            f"select count(*)::text from sync_run where org_id = '{ORG_ID}';",
        ).strip().splitlines()[-1].strip()
        runs_b = psql_app(
            f"select set_config('app.current_org','{org_b}',true);"
            f"select set_config('app.current_env','{env_b}',true);"
            f"select count(*)::text from sync_run where org_id = '{ORG_ID}';",
        ).strip().splitlines()[-1].strip()
        if runs_a != "0" and runs_b == "0":
            passou("sync_run isolado por organização")
        else:
            falhou(f"RLS vazou: orgA={runs_a} visível de B={runs_b}")

        caso("simulador Nautobot — somente GET")
        stats = stats_simulador()
        if stats.get("get", 0) >= 1 and stats.get("writes", 0) == 0:
            passou(f"GET={stats.get('get')} writes={stats.get('writes')}")
        else:
            falhou(f"esperado writes=0; stats={stats}")

    except FalhaValidacao as err:
        print(f"\nERRO: {err}", file=sys.stderr)
        return 2

    print(f"\n== validação reconciliação: {falhas} falha(s) ==")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
