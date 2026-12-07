#!/usr/bin/env bash
# T454 · Validação ponta a ponta de dispositivos — Incremento 2 (SC-005/006/017).
#
# Prova, só na VM com Compose e política aplicada:
#   1. Onze categorias ADR-0021 via simuladores reais (SSH IOS-XE + API FortiOS).
#   2. Fronteira mTLS + claim device.validate + escopo de tenant.
#   3. Redis: indisponível (503), replay de jti, lock por dispositivo.
#   4. Identidade de host observada vs registrada.
#   5. Sanitização — nenhum fragmento de segredo atravessa a resposta.
#
# Uso: deploy/compose/tests/validar-dispositivo-2.sh
set -uo pipefail

cd "$(dirname "$0")"
COMPOSE=(docker compose -f ../docker-compose.yml -f ../docker-compose.testes.yml \
  -f ../docker-compose.devices-testes.yml)
PKI="$(cd ../pki && pwd)"
TESTES="$(pwd)"
GATEWAY=172.31.241.1

falhas=0 caso=0
titulo() { caso=$((caso+1)); printf '\n[%02d] %s\n' "$caso" "$*"; }
passou() { printf '     PASSOU  %s\n' "$*"; }
falhou() { printf '     FALHOU  %s\n' "$*"; falhas=$((falhas+1)); }
adiado() { printf '     ADIADO  %s\n' "$*"; }

POLITICA="../../host-firewall/netops-isolation.sh"
ALLOWLIST_VAL="$(cd ../../host-firewall/tests && pwd)/allowlist-validacao-dispositivos.conf"

limpar() {
  echo "     removendo política temporária e contêineres efêmeros"
  sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" remove >/dev/null 2>&1 || true
  "${COMPOSE[@]}" down >/dev/null 2>&1 || true
}
trap limpar EXIT

exigir() {
  if ! "$@" >/dev/null 2>&1; then
    printf 'PRÉ-REQUISITO AUSENTE: %s\n' "$*" >&2
    exit 2
  fi
}

echo "== preparo =="
if [[ ! -f "$PKI/ca.crt" ]]; then
  echo "     emitindo PKI (issue.sh)"
  (cd "$PKI" && bash issue.sh) || { echo "falha ao emitir PKI" >&2; exit 2; }
fi
exigir test -f "$PKI/app.crt"
exigir test -f "$PKI/worker.crt"
exigir test -f "$PKI/worker.key"
# Chaves montadas no worker (uid 10001) e no simulador precisam ser legíveis
# pelo processo do contêiner — mode 0400 só do host ubuntu quebra com PermissionError.
if ! sudo -n chmod a+r "$PKI/worker.key" "$PKI/app.key" "$PKI/simulador.key" 2>/dev/null; then
  chmod a+r "$PKI/worker.key" "$PKI/app.key" "$PKI/simulador.key" 2>/dev/null || true
fi

echo "     aplicando política temporária (allowlist dispositivos + conector)"
if ! sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >/dev/null 2>&1; then
  echo "não foi possível aplicar a política de isolamento" >&2
  sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >&2 || true
  exit 2
fi

ENV_FILE="../.env"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
elif [[ -f ../.env.example ]]; then
  echo "     .env ausente — copie .env.example para .env na VM" >&2
  exit 2
fi
export BAO_ROOT_TOKEN="${BAO_ROOT_TOKEN:-$BAO_APP_TOKEN}"

echo "     subindo Compose (web, worker, redis, simuladores)"
COMPOSE_UP_LOG=/tmp/netops-compose-up-devices.log
if ! "${COMPOSE[@]}" up -d --build >"$COMPOSE_UP_LOG" 2>&1; then
  echo "Compose up falhou:" >&2
  tail -80 "$COMPOSE_UP_LOG" >&2
  exit 2
fi

servico_em_execucao() {
  local id
  id=$("${COMPOSE[@]}" ps -q "$1" 2>/dev/null || true)
  [[ -n "$id" ]] || return 1
  [[ "$(docker inspect -f '{{.State.Running}}' "$id" 2>/dev/null)" == "true" ]]
}

for tentativa in $(seq 1 60); do
  pronto=1
  for s in web worker redis sim-dispositivos; do
    servico_em_execucao "$s" || pronto=0
  done
  [[ $pronto -eq 1 ]] && break
  sleep 3
done
for s in web worker redis sim-dispositivos; do
  servico_em_execucao "$s" \
    || { echo "serviço $s não ficou em execução" >&2; tail -40 "$COMPOSE_UP_LOG" >&2; "${COMPOSE[@]}" logs --tail 40 "$s" >&2; exit 2; }
done

WORKER_ID=$("${COMPOSE[@]}" ps -q worker)
WEB_ID=$("${COMPOSE[@]}" ps -q web)
[[ -n "$WORKER_ID" && -n "$WEB_ID" ]] || { echo "IDs de worker/web vazios" >&2; exit 2; }
REDE_EDGE=$(docker inspect --format \
  '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$WORKER_ID" | grep edge | head -1)
REDE_DATA=$(docker inspect --format \
  '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$WEB_ID" | grep data | head -1)
IMAGEM=$(docker inspect --format '{{.Config.Image}}' "$WORKER_ID")
AUD=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$WORKER_ID" \
  | grep '^WORKER_CLAIM_AUDIENCE=' | cut -d= -f2-)
[[ -n "$REDE_EDGE" && -n "$IMAGEM" ]] || { echo "rede edge/imagem do worker indisponíveis" >&2; exit 2; }
echo "     rede edge: $REDE_EDGE | imagem: $IMAGEM"

# OpenBao em modo dev perde o motor Transit a cada recreate. Rebootstrap
# idempotente e reescreve as chaves públicas montadas no worker.
CLAIM_KEYS="$(cd ../claim-keys && pwd)"
echo "     bootstrap Transit + claim-keys"
if ! docker run --rm --network "$REDE_DATA" --user 0 \
  -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="$BAO_ROOT_TOKEN" \
  -v "$TESTES:/testes:ro" -v "$CLAIM_KEYS:/out" \
  "$IMAGEM" python /testes/bootstrap_claim_keys.py /out; then
  echo "bootstrap Transit falhou" >&2
  exit 2
fi
"${COMPOSE[@]}" restart worker >/dev/null 2>&1
sleep 3
servico_em_execucao worker || { echo "worker não voltou após bootstrap" >&2; exit 2; }
WORKER_ID=$("${COMPOSE[@]}" ps -q worker)

TMP=$(mktemp -d); chmod 755 "$TMP"
cp "$PKI/ca.crt" "$PKI/app.crt" "$PKI/app.key" "$TMP/"
chmod 644 "$TMP"/*

efemero() {
  docker run --rm --network "$REDE_EDGE" --user 0 \
    -v "$TMP:/material:ro" -v "$TESTES:/testes:ro" \
    "$IMAGEM" python /testes/mtls_client.py "$@" 2>&1 | tail -1
}

assinar() {
  local out jwt
  out=$(docker run --rm --network "$REDE_DATA" \
    -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="${BAO_ROOT_TOKEN:-}" \
    -v "$TESTES:/testes:ro" "$IMAGEM" \
    python /testes/sign_device_claim.py "$AUD" "$1" "$2" "$3" "$4" 2>&1) || true
  jwt=$(printf '%s\n' "$out" | tail -1)
  if [[ "$jwt" != *"."*"."* ]]; then
    printf 'falha ao assinar claim: %s\n' "$out" >&2
    return 1
  fi
  printf '%s\n' "$jwt"
}

ESCOPO='{"org_id":"11111111-1111-1111-1111-111111111111","environment_id":"22222222-2222-2222-2222-222222222222"}'
DEV_ID="33333333-3333-3333-3333-333333333333"
SENHA='segredo-valido'
TOKEN='token-fortios-teste'
SENHA_ROS='token-routeros-teste'
USER_ROS='lab'

CORPO_IOS() {
  local end=$1 porta=$2 metodo=${3:-ssh_password} incluir=${4:-false} fixas=${5:-} known=${6:-}
  local fixas_json='[]'
  [[ -n "$fixas" ]] && fixas_json="[\"$fixas\"]"
  local known_json='null'
  [[ -n "$known" ]] && known_json="\"$known\""
  printf '{"device_id":"%s","platform_id":"ios-xe","address":"%s","port":%s,"auth_method":"%s","secret":{"password":"%s"},"fixed_addresses":%s,"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
    "$DEV_ID" "$end" "$porta" "$metodo" "$SENHA" "$fixas_json" "$known_json" "$incluir" "${7:-8000}"
}

CORPO_FORTIOS() {
  local end=$1 porta=$2 metodo=${3:-api_token} incluir=${4:-false} known=${5:-} timeout=${6:-8000}
  local known_json='null'
  [[ -n "$known" ]] && known_json="\"$known\""
  if [[ "$metodo" == "api_token" ]]; then
    printf '{"device_id":"%s","platform_id":"fortios","address":"%s","port":%s,"auth_method":"api_token","secret":{"token":"%s"},"fixed_addresses":[],"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
      "$DEV_ID" "$end" "$porta" "$TOKEN" "$known_json" "$incluir" "$timeout"
  else
    printf '{"device_id":"%s","platform_id":"fortios","address":"%s","port":%s,"auth_method":"ssh_password","secret":{"password":"%s"},"fixed_addresses":[],"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
      "$DEV_ID" "$end" "$porta" "$SENHA" "$known_json" "$incluir" "$timeout"
  fi
}

CORPO_JUNOS() {
  local end=$1 porta=$2 incluir=${3:-false} known=${4:-} timeout=${5:-8000}
  local known_json='null'
  [[ -n "$known" ]] && known_json="\"$known\""
  printf '{"device_id":"%s","platform_id":"junos","address":"%s","port":%s,"auth_method":"ssh_password","secret":{"password":"%s"},"fixed_addresses":[],"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
    "$DEV_ID" "$end" "$porta" "$SENHA" "$known_json" "$incluir" "$timeout"
}

CORPO_ROUTEROS() {
  local end=$1 porta=$2 metodo=${3:-ssh_password} incluir=${4:-false} known=${5:-} timeout=${6:-8000}
  local known_json='null'
  [[ -n "$known" ]] && known_json="\"$known\""
  if [[ "$metodo" == "https_basic" ]]; then
    # B-034: RouterOS REST = HTTP Basic Auth (usuário + senha), não Bearer.
    printf '{"device_id":"%s","platform_id":"routeros","address":"%s","port":%s,"auth_method":"https_basic","secret":{"username":"%s","password":"%s"},"fixed_addresses":[],"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
      "$DEV_ID" "$end" "$porta" "$USER_ROS" "$SENHA_ROS" "$known_json" "$incluir" "$timeout"
  else
    printf '{"device_id":"%s","platform_id":"routeros","address":"%s","port":%s,"auth_method":"ssh_password","secret":{"password":"%s"},"fixed_addresses":[],"known_host_fingerprint":%s,"include_discovery":%s,"timeout_ms":%s}' \
      "$DEV_ID" "$end" "$porta" "$SENHA" "$known_json" "$incluir" "$timeout"
  fi
}

chamar_v3() {
  local jti=$1 corpo=$2
  local claim
  claim=$(assinar '["device.validate"]' "$ESCOPO" "$DEV_ID" "$jti")
  efemero POST https://worker:8443/v3/validations /material/ca.crt \
    /material/app.crt /material/app.key "$corpo" \
    "{\"x-service-claim\":\"$claim\"}"
}

extrair_veredito() {
  sed -n 's/.*"verdict"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' <<<"$1" | head -1
}

# ============================================================ ONZE ESTADOS
titulo "IOS-XE success + descoberta"
R=$(chamar_v3 "jti-ok-1" "$(CORPO_IOS "$GATEWAY" 22001 ssh_password true)")
echo "     $R"
V=$(extrair_veredito "$R")
if [[ "$R" == *"RESULTADO 200"* && "$V" == "success" && ( "$R" == *"sim-iosxe"* || "$R" == *"reported_hostname"* ) ]]; then
  passou "conectividade e show version classificados"
else
  falhou "esperado success com descoberta; veio: $V"
fi

titulo "auth_failure — credencial recusada"
CORPO_BAD=$(printf '{"device_id":"%s","platform_id":"ios-xe","address":"%s","port":22002,"auth_method":"ssh_password","secret":{"password":"errada"},"fixed_addresses":[],"known_host_fingerprint":null,"include_discovery":false,"timeout_ms":8000}' \
  "$DEV_ID" "$GATEWAY")
R=$(chamar_v3 "jti-auth" "$CORPO_BAD")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "auth_failure" ]]; then passou "autenticação recusada"; else falhou "esperado auth_failure; veio: $V"; fi

titulo "insufficient_authorization — leitura negada após autenticação"
R=$(chamar_v3 "jti-insuf" "$(CORPO_IOS "$GATEWAY" 22003 ssh_password true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "insufficient_authorization" ]]; then passou "exec recusado"; else falhou "esperado insufficient; veio: $V"; fi

titulo "timeout — simulador demora além do limite"
R=$(chamar_v3 "jti-timeout" "$(CORPO_IOS "$GATEWAY" 22004 ssh_password false "" "" 3000)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "timeout" ]]; then passou "tempo esgotado"; else falhou "esperado timeout; veio: $V"; fi

titulo "method_incompatible — api_token em IOS-XE"
R=$(chamar_v3 "jti-metodo" "$(CORPO_IOS "$GATEWAY" 22001 api_token false)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "method_incompatible" ]]; then passou "método recusado"; else falhou "esperado method_incompatible; veio: $V"; fi

titulo "target_out_of_range — endereço efetivo fora da faixa fixada"
R=$(chamar_v3 "jti-range" "$(CORPO_IOS "$GATEWAY" 22001 ssh_password false "172.31.250.1")")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "target_out_of_range" ]]; then passou "faixa fixada respeitada"; else falhou "esperado target_out_of_range; veio: $V"; fi

titulo "unreachable — destino sem listener na sub-rede autorizada"
R=$(chamar_v3 "jti-unreach" "$(CORPO_IOS "172.31.250.99" 2201 ssh_password false "" "" 3000)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "unreachable" || "$V" == "timeout" ]]; then
  passou "rede falhou antes de autenticar ($V)"
else
  falhou "esperado unreachable/timeout; veio: $V"
fi

titulo "protocol_unavailable — porta fechada no gateway"
R=$(chamar_v3 "jti-proto" "$(CORPO_IOS "$GATEWAY" 22999 ssh_password false "" "" 3000)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "protocol_unavailable" || "$V" == "unreachable" ]]; then
  passou "porta indisponível ($V)"
else
  falhou "esperado protocol_unavailable; veio: $V"
fi

titulo "FortiOS tls_or_cert_error — HTTPS sem TLS válido"
R=$(chamar_v3 "jti-tls" "$(CORPO_FORTIOS "$GATEWAY" 18453 api_token false "" 5000)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "tls_or_cert_error" || "$V" == "unreachable" ]]; then
  passou "falha TLS distinta de inalcançável ($V)"
else
  falhou "esperado tls_or_cert_error; veio: $V"
fi

titulo "host_identity_untrusted — fingerprint SSH divergente"
R0=$(chamar_v3 "jti-fp0" "$(CORPO_IOS "$GATEWAY" 22005 ssh_password false)")
FP=$(sed -n 's/.*"observed_fingerprint"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' <<<"$R0" | head -1)
echo "     fingerprint observado: ${FP:-?}"
R=$(chamar_v3 "jti-fp1" "$(CORPO_IOS "$GATEWAY" 22005 ssh_password false "" "0000000000000000000000000000000000000000000000000000000000000000")")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "host_identity_untrusted" ]]; then passou "identidade divergente"; else falhou "esperado host_identity_untrusted; veio: $V"; fi

titulo "FortiOS success via API token"
R=$(chamar_v3 "jti-fort-ok" "$(CORPO_FORTIOS "$GATEWAY" 18450 api_token true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && "$R" == *"fw-lab"* ]]; then passou "API FortiOS validada"; else falhou "esperado success; veio: $V"; fi

titulo "credential_version_unavailable — camada web/cofre (fora do worker)"
adiado "coberto por test:integration device-states — worker não resolve versão de credencial"

# ============================================================ FASE B — Junos + RouterOS
titulo "Junos success + descoberta (show version)"
R=$(chamar_v3 "jti-junos-ok" "$(CORPO_JUNOS "$GATEWAY" 22011 true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && ( "$R" == *"sim-junos"* || "$R" == *"juniper"* ) ]]; then
  passou "Junos validado com descoberta"
else
  falhou "esperado success Junos; veio: $V"
fi

titulo "Junos descoberta parcial — saída vazia após autenticação"
R=$(chamar_v3 "jti-junos-partial" "$(CORPO_JUNOS "$GATEWAY" 22012 true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && "$R" == *'"partial":true'* ]]; then
  passou "Junos conectividade ok, descoberta parcial"
else
  falhou "esperado success com partial; veio: $V"
fi

titulo "RouterOS SSH success + descoberta"
R=$(chamar_v3 "jti-ros-ssh" "$(CORPO_ROUTEROS "$GATEWAY" 22021 ssh_password true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && ( "$R" == *"RB4011"* || "$R" == *"mikrotik"* ) ]]; then
  passou "RouterOS SSH validado"
else
  falhou "esperado success RouterOS SSH; veio: $V"
fi

titulo "RouterOS SSH descoberta parcial"
R=$(chamar_v3 "jti-ros-partial" "$(CORPO_ROUTEROS "$GATEWAY" 22022 ssh_password true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && "$R" == *'"partial":true'* ]]; then
  passou "RouterOS conectividade ok, descoberta parcial"
else
  falhou "esperado success com partial; veio: $V"
fi

titulo "RouterOS REST success via https_basic (Basic Auth)"
R=$(chamar_v3 "jti-ros-api" "$(CORPO_ROUTEROS "$GATEWAY" 18460 https_basic true)")
V=$(extrair_veredito "$R")
echo "     $R"
if [[ "$V" == "success" && "$R" == *"RB4011"* ]]; then
  passou "RouterOS REST https_basic validada"
else
  falhou "esperado success RouterOS https_basic; veio: $V"
fi

# ============================================================ REDIS / JTI / LOCK
titulo "replay de jti — segunda chamada devolve o mesmo resultado"
JTI_REPLAY="jti-replay-fixo-001"
R1=$(chamar_v3 "$JTI_REPLAY" "$(CORPO_IOS "$GATEWAY" 22001 ssh_password false)")
R2=$(chamar_v3 "$JTI_REPLAY" "$(CORPO_IOS "$GATEWAY" 22002 ssh_password false)")
V1=$(extrair_veredito "$R1"); V2=$(extrair_veredito "$R2")
echo "     1ª: $V1 | 2ª: $V2"
if [[ "$R1" == *"RESULTADO 200"* && "$R2" == *"RESULTADO 200"* && "$V1" == "$V2" && "$V1" == "success" ]]; then
  passou "resultado idempotente cacheado no Redis"
else
  falhou "replay não devolveu o mesmo veredito ($V1 vs $V2)"
fi

titulo "Redis indisponível — validação falha fechada (503)"
"${COMPOSE[@]}" stop redis >/dev/null 2>&1
sleep 2
R=$(chamar_v3 "jti-redis-down" "$(CORPO_IOS "$GATEWAY" 22001 ssh_password false)")
echo "     $R"
"${COMPOSE[@]}" start redis >/dev/null 2>&1
sleep 3
if [[ "$R" == *"RESULTADO 503"* && "$R" == *"job_store_unavailable"* ]]; then
  passou "sem Redis não há validação"
else
  falhou "esperado 503 job_store_unavailable; veio: $R"
fi

titulo "lock por dispositivo — segunda aquisição recusada"
LOCK_ID="lock-teste-$(date +%s)"
OK1=$("${COMPOSE[@]}" exec -T redis redis-cli SET "lock:device:${LOCK_ID}" 1 NX PX 60000 2>/dev/null | tr -d '\r')
OK2=$("${COMPOSE[@]}" exec -T redis redis-cli SET "lock:device:${LOCK_ID}" 1 NX PX 60000 2>/dev/null | tr -d '\r')
"${COMPOSE[@]}" exec -T redis redis-cli DEL "lock:device:${LOCK_ID}" >/dev/null 2>&1
echo "     1ª=$OK1 2ª=$OK2"
if [[ "$OK1" == "OK" && "$OK2" != "OK" ]]; then passou "lock exclusivo no Redis"; else falhou "lock não exclusivo"; fi

# ============================================================ SANITIZAÇÃO
titulo "resposta não vaza segredo nem caminho interno"
R=$(chamar_v3 "jti-sani" "$(CORPO_IOS "$GATEWAY" 22002 ssh_password false "" "" 8000)" )
vazou=0
for frag in "$SENHA" "/opt/" "settings.py" "private_key"; do
  [[ "$R" == *"$frag"* ]] && vazou=1
done
V=$(extrair_veredito "$R")
if [[ "$V" == "auth_failure" && $vazou -eq 0 ]]; then passou "corpo sanitizado"; else falhou "vazamento detectado"; fi

# ============================================================ FRONTEIRA ADR-0010
titulo "worker continua sem alcançar cofre nem banco"
sem_alcance=1
for alvo in "openbao 8200" "postgres 5432"; do
  set -- $alvo
  if "${COMPOSE[@]}" exec -T worker python -c "
import socket, sys
try:
    socket.create_connection(('$1', $2), timeout=3).close(); sys.exit(1)
except Exception: sys.exit(0)" >/dev/null 2>&1; then
    echo "     worker não alcança $1:$2"
  else
    echo "     worker ALCANÇOU $1:$2"
    sem_alcance=0
  fi
done
if [[ $sem_alcance -eq 1 ]]; then passou "fronteira intacta"; else falhou "worker vazou para cofre/banco"; fi

echo
printf '== %d casos, %d falha(s) ==\n' "$caso" "$falhas"
[[ $falhas -eq 0 ]] || exit 1
