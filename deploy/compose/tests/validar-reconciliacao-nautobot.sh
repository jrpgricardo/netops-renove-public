#!/usr/bin/env bash
# T533 · Validação ponta a ponta — reconciliação Nautobot (Inc 3A).
#
# Prova na VM com Compose real, mTLS, política de isolamento e simulador:
#   - RBAC (connector.sync / sync.read)
#   - Importação canônica, match por serial, candidato IP+site
#   - Conflitos estruturais, RLS e ausência de escrita no Nautobot
#   - Histórico por conector e métricas em /api/availability (T535/T536)
#
# Uso: deploy/compose/tests/validar-reconciliacao-nautobot.sh
set -uo pipefail

cd "$(dirname "$0")"
COMPOSE_DIR="$(cd .. && pwd)"
if [[ -n "${NETOPS_INC3A_ISOLATED:-}" ]]; then
  # shellcheck source=inc3a-validation-env.sh
  source "$(dirname "$0")/inc3a-validation-env.sh"
  COMPOSE=(docker compose --env-file "$NETOPS_ENV_FILE" \
    -f "$COMPOSE_DIR/docker-compose.yml" \
    -f "$COMPOSE_DIR/docker-compose.testes.yml" \
    -f "$COMPOSE_DIR/docker-compose.reconciliacao-testes.yml" \
    -f "$COMPOSE_DIR/docker-compose.inc3a-validation.yml")
  PKI="$NETOPS_PKI_DIR"
  ALLOWLIST_VAL="$(cd ../../host-firewall/tests && pwd)/allowlist-validacao-inc3a.conf"
  GATEWAY="${NETOPS_GATEWAY}"
  PORTA_NAUTOBOT="${NETOPS_NAUTOBOT_PORT}"
  WEB_PORT="${NETOPS_WEB_PORT}"
  ENV_FILE="$NETOPS_ENV_FILE"
  CLAIM_KEYS="$NETOPS_CLAIM_KEYS_DIR"
else
  COMPOSE=(docker compose -f ../docker-compose.yml -f ../docker-compose.testes.yml \
    -f ../docker-compose.reconciliacao-testes.yml)
  PKI="$(cd ../pki && pwd)"
  ALLOWLIST_VAL="$(cd ../../host-firewall/tests && pwd)/allowlist-validacao-reconciliacao.conf"
  GATEWAY=172.31.241.1
  PORTA_NAUTOBOT=18444
  WEB_PORT=3000
  ENV_FILE="../.env"
  CLAIM_KEYS="$(cd ../claim-keys && pwd)"
fi
TESTES="$(pwd)"

falhas=0
titulo() { printf '\n== %s ==\n' "$*"; }
passou() { printf '     PASSOU  %s\n' "$*"; }
falhou() { printf '     FALHOU  %s\n' "$*"; falhas=$((falhas+1)); }

POLITICA="../../host-firewall/netops-isolation.sh"

limpar() {
  echo "     removendo política temporária e contêineres efêmeros"
  sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" remove >/dev/null 2>&1 || true
  if [[ -n "${NETOPS_INC3A_ISOLATED:-}" ]]; then
    COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-inc3a-validation}" "${COMPOSE[@]}" down >/dev/null 2>&1 || true
  else
    "${COMPOSE[@]}" down >/dev/null 2>&1 || true
  fi
}
trap limpar EXIT

exigir() {
  if ! "$@" >/dev/null 2>&1; then
    printf 'PRÉ-REQUISITO AUSENTE: %s\n' "$*" >&2
    exit 2
  fi
}

titulo "preparo"
if [[ ! -f "$PKI/ca.crt" ]]; then
  echo "     emitindo PKI (issue.sh)"
  (cd "$PKI" && bash issue.sh) || { echo "falha ao emitir PKI" >&2; exit 2; }
fi
exigir test -f "$PKI/app.crt"
exigir test -f "$PKI/worker.crt"

if [[ ! -f "$PKI/simulador.crt" ]]; then
  echo "     emitindo certificado do simulador Nautobot"
  ( cd "$PKI"
    openssl req -newkey rsa:2048 -sha256 -nodes \
      -keyout simulador.key -out simulador.csr \
      -subj "/O=NetOps/OU=Simulado/CN=nautobot-sim" 2>/dev/null
    printf 'subjectAltName=DNS:nautobot-sim,IP:%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$GATEWAY" > simulador.ext
    sudo -n openssl x509 -req -in simulador.csr -CA ca.crt -CAkey ca.key \
      -CAcreateserial -out simulador.crt -days 365 -sha256 -extfile simulador.ext
    sudo -n rm -f simulador.csr simulador.ext
    sudo -n chmod 644 simulador.crt simulador.key )
fi
chmod a+r "$PKI/worker.key" "$PKI/app.key" "$PKI/simulador.key" 2>/dev/null || true

echo "     aplicando política temporária (allowlist reconciliação)"
if ! sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >/dev/null 2>&1; then
  echo "não foi possível aplicar a política de isolamento" >&2
  sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >&2 || true
  exit 2
fi

ENV_FILE="${ENV_FILE:-../.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
else
  echo "     .env ausente — copie .env.example para .env na VM ou use modo inc3a isolado" >&2
  exit 2
fi
export BAO_ROOT_TOKEN="${BAO_ROOT_TOKEN:-$BAO_APP_TOKEN}"

if [[ -n "${NETOPS_INC3A_ISOLATED:-}" ]]; then
  COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-netops-inc3a-validation}" \
    "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true
  mapfile -t _inc3a_orfaos < <(docker ps -aq \
    --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME:-netops-inc3a-validation}" 2>/dev/null || true)
  if ((${#_inc3a_orfaos[@]})); then
    docker rm -f "${_inc3a_orfaos[@]}" >/dev/null 2>&1 || true
  fi
fi

titulo "subindo Compose"
COMPOSE_UP_LOG=/tmp/netops-compose-up-reconciliacao.log
if ! "${COMPOSE[@]}" up -d --build >"$COMPOSE_UP_LOG" 2>&1; then
  echo "Compose up falhou:" >&2
  tail -80 "$COMPOSE_UP_LOG" >&2
  exit 2
fi

for tentativa in $(seq 1 60); do
  pronto=1
  for s in web worker redis sim-nautobot; do
    id=$("${COMPOSE[@]}" ps -q "$s" 2>/dev/null || true)
    [[ -n "$id" && "$(docker inspect -f '{{.State.Running}}' "$id" 2>/dev/null)" == "true" ]] || pronto=0
  done
  [[ $pronto -eq 1 ]] && break
  sleep 3
done

WORKER_ID=$("${COMPOSE[@]}" ps -q worker)
WEB_ID=$("${COMPOSE[@]}" ps -q web)
[[ -n "$WORKER_ID" && -n "$WEB_ID" ]] || {
  echo "serviços web/worker não subiram" >&2
  tail -40 "$COMPOSE_UP_LOG" >&2
  "${COMPOSE[@]}" logs --tail 30 web worker sim-nautobot 2>&1 | tail -40 >&2
  exit 2
}
IMAGEM=$(docker inspect --format '{{.Config.Image}}' "$WORKER_ID")
REDE_DATA=$(docker inspect --format \
  '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$WEB_ID" | grep data | head -1)
REDE_EDGE=$(docker inspect --format \
  '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$WORKER_ID" | grep edge | head -1)
[[ -n "$REDE_DATA" && -n "$REDE_EDGE" ]] || {
  echo "redes edge/data indisponíveis (data=$REDE_DATA edge=$REDE_EDGE)" >&2
  exit 2
}
CLAIM_KEYS="${CLAIM_KEYS:-$(cd ../claim-keys && pwd)}"

titulo "migrações do banco"
REPO_ROOT="$(cd ../../.. && pwd)"
PG_USER=netops_owner
if ! "${COMPOSE[@]}" exec -T postgres psql -U netops_boot -d netops -tAc \
  "SELECT 1 FROM pg_roles WHERE rolname = 'netops_owner'" 2>/dev/null | grep -q 1; then
  echo "     volume novo — migrações como netops_boot até 0018 criar netops_owner"
  PG_USER=netops_boot
fi
PSQL=( "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d netops )
if ! "${PSQL[@]}" -c "
  CREATE TABLE IF NOT EXISTS schema_migrations (
    versao      text        PRIMARY KEY,
    aplicada_em timestamptz NOT NULL DEFAULT now()
  );
" > /tmp/netops-migrate-reconciliacao.log 2>&1; then
  echo "migrações falharam (schema_migrations):" >&2
  tail -20 /tmp/netops-migrate-reconciliacao.log >&2
  exit 2
fi
# Volume legado: só no modo não isolado (stack compartilhado).
if [[ -z "${NETOPS_INC3A_ISOLATED:-}" ]]; then
mig_count="$("${PSQL[@]}" -tAc "SELECT COUNT(*) FROM schema_migrations" 2>/dev/null || echo 0)"
org_exists="$("${PSQL[@]}" -tAc "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organization' LIMIT 1" 2>/dev/null || true)"
connector_exists="$("${PSQL[@]}" -tAc "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'connector' LIMIT 1" 2>/dev/null || true)"
if [[ "$mig_count" == "0" && "$org_exists" == "1" ]]; then
  echo "     baseline: banco pré-existente sem schema_migrations (até 0020)" | tee -a /tmp/netops-migrate-reconciliacao.log
  for arquivo in "$REPO_ROOT"/db/migrations/*.sql; do
    base=$(basename "$arquivo")
    num=$((10#${base%%_*}))
    [[ $num -le 20 ]] || continue
    "${PSQL[@]}" -c "INSERT INTO schema_migrations (versao) VALUES ('${base}') ON CONFLICT DO NOTHING;" \
      >> /tmp/netops-migrate-reconciliacao.log 2>&1 || true
  done
fi
if [[ "$connector_exists" != "1" ]]; then
  mig_0021="$("${PSQL[@]}" -tAc "SELECT 1 FROM schema_migrations WHERE versao = '0021_conectores.sql' LIMIT 1" 2>/dev/null || true)"
  if [[ "$mig_0021" == "1" ]]; then
    echo "     reparo: migrações 0021+ marcadas sem esquema — reaplicando" | tee -a /tmp/netops-migrate-reconciliacao.log
    "${PSQL[@]}" -c "DELETE FROM schema_migrations WHERE versao >= '0021_conectores.sql';" \
      >> /tmp/netops-migrate-reconciliacao.log 2>&1 || true
  fi
fi
fi
executadas=0
for arquivo in "$REPO_ROOT"/db/migrations/*.sql; do
  base=$(basename "$arquivo")
  if [[ "$("${PSQL[@]}" -tAc "SELECT 1 FROM schema_migrations WHERE versao = '${base}' LIMIT 1" 2>>/tmp/netops-migrate-reconciliacao.log)" == "1" ]]; then
    echo "     · ${base} — já aplicada"
    continue
  fi
  if ! {
    echo "BEGIN;"
    cat "$arquivo"
    echo "INSERT INTO schema_migrations (versao) VALUES ('${base}');"
    echo "COMMIT;"
  } | "${PSQL[@]}" >> /tmp/netops-migrate-reconciliacao.log 2>&1; then
    echo "migração ${base} falhou:" >&2
    tail -30 /tmp/netops-migrate-reconciliacao.log >&2
    exit 2
  fi
  executadas=$((executadas + 1))
  echo "     ✔ ${base}"
done
  echo "     ${executadas} migração(ões) aplicada(s)" >> /tmp/netops-migrate-reconciliacao.log
passou "schema atualizado"
# Após 0018, preferir netops_owner para o restante do script.
if [[ "$PG_USER" == "netops_boot" ]]; then
  PSQL=( "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U netops_owner -d netops )
fi

if [[ -n "${NETOPS_INC3A_ISOLATED:-}" ]]; then
  echo "     alinhando senhas dos papéis ao .env isolado (0001/0018 usam placeholders)"
  "${COMPOSE[@]}" exec -T postgres psql -U netops_boot -d netops -v ON_ERROR_STOP=1 <<-EOSQL
ALTER ROLE netops_app PASSWORD '${APP_DB_PASSWORD}';
ALTER ROLE netops_admin PASSWORD '${NETOPS_ADMIN_PASSWORD}';
EOSQL
fi

titulo "pré-checagem credenciais da aplicação"
# netops_owner via socket local no postgres; netops_app usa TCP — senha do .env deve
# coincidir com o volume ou a web devolve 500 em todas as rotas autenticadas.
if ! docker run --rm --network "$REDE_DATA" \
  -e PGPASSWORD="${APP_DB_PASSWORD}" \
  postgres:16-alpine \
  psql -h postgres -U netops_app -d netops -c "SELECT 1" \
  > /tmp/netops-preflight-app-db.log 2>&1; then
  echo "APP_DB_PASSWORD em deploy/compose/.env não autentica netops_app na rede Docker." >&2
  echo "O volume PostgreSQL foi provisionado com outras senhas — alinhe .env ao volume" >&2
  echo "ou redefina a senha do papel (sem prune/reset de volume)." >&2
  tail -8 /tmp/netops-preflight-app-db.log >&2
  exit 2
fi
passou "netops_app autentica via rede data"

for tentativa in $(seq 1 30); do
  if curl -sf -o /dev/null "http://127.0.0.1:${WEB_PORT}/login" 2>/dev/null; then
    break
  fi
  sleep 2
done
curl -sf -o /dev/null "http://127.0.0.1:${WEB_PORT}/login" \
  || { echo "web não respondeu em :${WEB_PORT}" >&2; exit 2; }

titulo "bootstrap Transit + claim-keys"
if ! docker run --rm --network "$REDE_DATA" --user 0 \
  -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" \
  -v "$TESTES:/testes:ro" -v "$CLAIM_KEYS:/out" \
  "$IMAGEM" python /testes/bootstrap_claim_keys.py /out; then
  echo "bootstrap Transit falhou" >&2
  exit 2
fi
"${COMPOSE[@]}" restart worker web >/dev/null 2>&1
sleep 5

titulo "casos de API (validar_reconciliacao_nautobot.py)"
export POSTGRES_PASSWORD APP_DB_PASSWORD NETOPS_ADMIN_PASSWORD BAO_APP_TOKEN BAO_ROOT_TOKEN
export NETOPS_BASE_URL="http://127.0.0.1:${WEB_PORT}"
export NETOPS_COMPOSE_CMD="${COMPOSE[*]}"
export NETOPS_COMPOSE_CWD="$(pwd)"
export NETOPS_NAUTOBOT_URL="https://${GATEWAY}:${PORTA_NAUTOBOT}"

if python3 "$TESTES/validar_reconciliacao_nautobot.py"; then
  passou "runner Python concluiu sem falhas"
else
  rc=$?
  if [[ $rc -eq 2 ]]; then
    echo "erro fatal no runner" >&2
    exit 2
  fi
  falhou "runner Python reportou falhas"
fi

titulo "mTLS — inventário exige claim connector.sync"
TMP=$(mktemp -d); chmod 755 "$TMP"
cp "$PKI/ca.crt" "$PKI/app.crt" "$PKI/app.key" "$TMP/"
chmod 644 "$TMP"/*
AUD=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$WORKER_ID" \
  | grep '^WORKER_CLAIM_AUDIENCE=' | cut -d= -f2-)

efemero() {
  docker run --rm --network "$REDE_EDGE" \
    -v "$TMP:/material:ro" -v "$TESTES:/testes:ro" \
    "$IMAGEM" python /testes/mtls_client.py "$@" 2>&1 | tail -1
}

CORPO=$(printf '{"base_url":"https://%s:%s","secret":"token-do-simulado","timeout_ms":8000,"offset":0,"limit":50}' \
  "$GATEWAY" "$PORTA_NAUTOBOT")
R=$(efemero POST https://worker:8443/v2/nautobot-inventory /material/ca.crt \
      /material/app.crt /material/app.key "$CORPO")
if [[ "$R" == *"RESULTADO 401"* && "$R" == *"claim_ausente"* ]]; then
  passou "sem claim o worker recusa inventário"
else
  falhou "esperado 401 claim_ausente; veio: $R"
fi

CLAIM=$(docker run --rm --network "$REDE_DATA" \
  -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" \
  -v "$TESTES:/testes:ro" "$IMAGEM" \
  python /testes/sign_claim.py "$AUD" '["connector.sync"]' \
  '{"org_id":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","environment_id":"bbbbbbbb-cccc-dddd-eeee-ffff00000001"}' \
  2>&1 | tail -1)
if [[ "$CLAIM" == *.*.* ]]; then
  R=$(efemero POST https://worker:8443/v2/nautobot-inventory /material/ca.crt \
        /material/app.crt /material/app.key "$CORPO" \
        "{\"x-service-claim\":\"$CLAIM\"}")
  if [[ "$R" == *"RESULTADO 200"* && "$R" == *"sw-core-01"* ]]; then
    passou "inventário mTLS com claim connector.sync"
  else
    falhou "esperado 200 com inventário; veio: $R"
  fi
else
  falhou "não foi possível assinar claim: $CLAIM"
fi

printf '\n== %d falha(s) ==\n' "$falhas"
exit $(( falhas > 0 ? 1 : 0 ))
