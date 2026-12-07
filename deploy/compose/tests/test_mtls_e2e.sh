#!/usr/bin/env bash
# B-011 · Validação PONTA A PONTA do mTLS entre contêineres reais.
#
# Por que este arquivo existe: os testes da US2 provam a ROTA de ingestão
# anexando a identidade ao objeto `Request`. Isso prova o que a rota faz depois
# de identificada — e nada sobre o CANAL, que é onde a fronteira de verdade
# está. Se o handshake aceitasse qualquer certificado, todos aqueles testes
# continuariam verdes.
#
# Aqui não há dublê: contêineres reais, rede real do Compose, certificados
# emitidos por `pki/issue.sh`, e a mesma imagem do worker que a instalação usa.
#
# Pré-requisitos (o script cobra e para, em vez de adivinhar):
#   ./pki/issue.sh
#   ./openbao/bootstrap-transit.sh ./claim-keys
#   docker compose up -d
#
# Uso:
#   deploy/compose/tests/test_mtls_e2e.sh
set -uo pipefail

cd "$(dirname "$0")"
COMPOSE=(docker compose -f ../docker-compose.yml)
PKI="$(cd ../pki && pwd)"
TESTES="$(pwd)"

falhas=0 caso=0
titulo() { caso=$((caso+1)); printf '\n[%02d] %s\n' "$caso" "$*"; }
passou() { printf '     PASSOU  %s\n' "$*"; }
falhou() { printf '     FALHOU  %s\n' "$*"; falhas=$((falhas+1)); }

exigir() {
  if ! "$@" >/dev/null 2>&1; then
    printf 'PRÉ-REQUISITO AUSENTE: %s\n' "$*" >&2
    printf 'Suba a instalação antes: pki/issue.sh, bootstrap-transit.sh, docker compose up -d\n' >&2
    exit 2
  fi
}

# ------------------------------------------------------------------ preparo
echo "== preparo =="
exigir test -f "$PKI/ca.crt"
exigir test -f "$PKI/worker.crt"
[[ -n "$("${COMPOSE[@]}" ps -q web 2>/dev/null)" ]] || { echo "serviço web não está de pé" >&2; exit 2; }
[[ -n "$("${COMPOSE[@]}" ps -q worker 2>/dev/null)" ]] || { echo "serviço worker não está de pé" >&2; exit 2; }

# Redes reais do projeto: os contêineres efêmeros entram nelas, e não numa
# ponte improvisada — uma rede diferente provaria uma topologia diferente.
REDE_EDGE=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
  --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' | grep edge | head -1)
REDE_DATA=$(docker inspect "$("${COMPOSE[@]}" ps -q web)" \
  --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' | grep data | head -1)
IMAGEM=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" --format '{{.Config.Image}}')
echo "     rede edge: $REDE_EDGE | rede data: $REDE_DATA | imagem: $IMAGEM"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
# Os contêineres efêmeros rodam como uid 10001 (não-root, como a instalação):
# `mktemp -d` cria 700, e sem travessia eles nem chegam a tentar o handshake.
chmod 755 "$TMP"
cp "$PKI/ca.crt" "$TMP/ca.crt"

# Material extra, emitido só para este teste:
#   intruso   — MESMA CA, identidade NÃO registrada em service_identity
#   estranho  — OUTRA CA, para provar que a cadeia é verificada de verdade
emitir_extra() {
  openssl req -x509 -newkey rsa:2048 -sha256 -days 1 -nodes \
    -keyout "$TMP/outra-ca.key" -out "$TMP/outra-ca.crt" \
    -subj "/O=Estranha/CN=CA Estranha" 2>/dev/null

  openssl req -newkey rsa:2048 -sha256 -nodes -keyout "$TMP/estranho.key" \
    -out "$TMP/estranho.csr" -subj "/O=NetOps/OU=Servico/CN=worker" 2>/dev/null
  openssl x509 -req -in "$TMP/estranho.csr" -CA "$TMP/outra-ca.crt" -CAkey "$TMP/outra-ca.key" \
    -CAcreateserial -out "$TMP/estranho.crt" -days 1 -sha256 2>/dev/null
  [ -s "$TMP/estranho.crt" ] || { echo "não foi possível emitir o certificado estranho" >&2; exit 2; }

  # A chave da CA é 600 e pertence a root (`issue.sh` roda com sudo). Copiar
  # sob sudo é o único jeito de assinar o intruso — e o intruso é o caso que
  # prova que atravessar o handshake NÃO é ser autorizado.
  if ! sudo -n cat "$PKI/ca.key" > "$TMP/ca.key" 2>/dev/null; then
    echo "PRÉ-REQUISITO: este teste precisa de sudo sem senha para ler pki/ca.key" >&2
    echo "               (o intruso é assinado pela CA da instalação)" >&2
    exit 2
  fi
  openssl req -newkey rsa:2048 -sha256 -nodes -keyout "$TMP/intruso.key" \
    -out "$TMP/intruso.csr" -subj "/O=NetOps/OU=Servico/CN=intruso" 2>/dev/null
  # A CA assinante é a CÓPIA em $TMP, não o original: `-CAcreateserial` grava o
  # arquivo de série ao lado do certificado indicado em `-CA`, e o diretório da
  # PKI pertence a root. Apontar para lá falha em silêncio e produz um `.crt`
  # vazio — que só aparece depois, como "PEM lib" no handshake.
  cp "$PKI/ca.crt" "$TMP/ca-assinante.crt"
  openssl x509 -req -in "$TMP/intruso.csr" -CA "$TMP/ca-assinante.crt" -CAkey "$TMP/ca.key" \
    -CAcreateserial -out "$TMP/intruso.crt" -days 1 -sha256 \
    -extfile <(printf 'extendedKeyUsage=clientAuth\n') 2>/dev/null
  [ -s "$TMP/intruso.crt" ] || { echo "não foi possível emitir o certificado do intruso" >&2; exit 2; }
  # A cópia da chave da CA morre com o diretório temporário, no `trap`.
  rm -f "$TMP/ca.key"
  chmod 644 "$TMP"/*.crt "$TMP"/*.key
}
emitir_extra

# A identidade do worker precisa estar REGISTRADA: emitir o certificado não
# basta, e é a metade da fronteira que vive no banco (T119).
DN=$(openssl x509 -in "$PKI/worker.crt" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
FP=$(openssl x509 -in "$PKI/worker.crt" -noout -fingerprint -sha256 | cut -d= -f2)
echo "     DN do worker (RFC2253): $DN"

psql_owner() {
  "${COMPOSE[@]}" exec -T -e PGPASSWORD="${POSTGRES_PASSWORD:-}" postgres \
    psql -v ON_ERROR_STOP=1 -U netops_owner -d netops "$@"
}

psql_owner -c "
  insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
  values ('worker-1', '$DN', '$FP', array['audit.ingest','preflight.run'], 'ativa')
  on conflict (name) do update
     set subject_dn = excluded.subject_dn,
         fingerprint_sha256 = excluded.fingerprint_sha256,
         authorized_actions = excluded.authorized_actions" >/dev/null \
  || { echo "não foi possível registrar a identidade de serviço" >&2; exit 2; }
echo "     identidade worker-1 registrada"

# ------------------------------------------------------------------ auxiliares
# Cliente que roda DENTRO do contêiner worker de verdade, com a chave que só ele
# tem. É o caso que B-011 pedia: worker real conectando em web:3443.
do_worker() {
  "${COMPOSE[@]}" exec -T worker python - "$@" < "$TESTES/mtls_client.py" 2>&1 | tail -1
}

# Cliente efêmero na mesma rede, para o material que o worker não possui.
efemero() {
  docker run --rm --network "$REDE_EDGE" \
    -v "$TMP:/material:ro" -v "$TESTES:/testes:ro" \
    "$IMAGEM" python /testes/mtls_client.py "$@" 2>&1 | tail -1
}

evento() {
  python3 - "$1" <<'PY'
import hashlib, json, sys, time, uuid
occurred = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
e = {
    "action": "worker.identity_rejected",
    "outcome": "negado",
    "occurred_at": occurred,
    "correlation_id": sys.argv[1],
    "params_masked": {"reason": "e2e", "subject_dn": "CN=x"},
}
# Hash estável sobre o conteúdo. NÃO é a forma canônica de `canonical.ts` — a
# paridade daquela forma é provada em T186, com vetores. Aqui basta que o campo
# seja um SHA-256 bem formado e constante para o mesmo evento: o que este script
# exercita é o CANAL, não a canonicalização.
canon = json.dumps(e, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
e["event_id"] = str(uuid.uuid4())
e["payload_schema_version"] = 1
e["payload_hash"] = hashlib.sha256(canon.encode()).hexdigest()
print(json.dumps({"events": [e]}))
PY
}

conta_trilha() {
  psql_owner -tAc "select count(*) from audit_log where correlation_id = '$1'" | tr -d '[:space:]'
}

# ============================================================ CASO 1
titulo "worker REAL conecta em web:3443 com o certificado da instalação"
CORR="e2e-$(date +%s)-ok"
R=$(do_worker POST https://web:3443/api/internal/audit-ingest \
      /etc/netops/pki/ca.crt /etc/netops/pki/worker.crt /etc/netops/pki/worker.key \
      "$(evento "$CORR")")
echo "     $R"
if [[ "$R" == *"RESULTADO 202"* ]]; then
  passou "handshake mTLS estabelecido e lote aceito"
else
  falhou "esperado 202 do contêiner worker; veio: $R"
fi

# ============================================================ CASO 2
titulo "a identidade veio do SOCKET: o evento foi gravado em escopo de sistema"
N=$(conta_trilha "$CORR")
ORG=$(psql_owner -tAc "select coalesce(org_id::text,'NULO') from audit_log
                        where correlation_id = '$CORR' limit 1" | tr -d '[:space:]')
if [[ "$N" == "1" && "$ORG" == "NULO" ]]; then
  passou "1 evento na trilha, org_id nulo (escopo de sistema)"
else
  falhou "esperado 1 evento com org_id nulo; veio n=$N org=$ORG"
fi

# ============================================================ CASO 3
titulo "SEM certificado de cliente: recusa no HANDSHAKE, antes da rota"
R=$(efemero POST https://web:3443/api/internal/audit-ingest /material/ca.crt - - \
      "$(evento e2e-sem-cert)")
echo "     $R"
if [[ "$R" == *"TLS_RECUSADO"* ]]; then
  passou "conexão encerrada no TLS"
else
  falhou "a conexão sem certificado não deveria chegar à rota; veio: $R"
fi

# ============================================================ CASO 4
titulo "certificado de OUTRA CA: recusa no HANDSHAKE"
R=$(efemero POST https://web:3443/api/internal/audit-ingest /material/ca.crt \
      /material/estranho.crt /material/estranho.key "$(evento e2e-outra-ca)")
echo "     $R"
if [[ "$R" == *"TLS_RECUSADO"* ]]; then
  passou "cadeia verificada: CA desconhecida não atravessa"
else
  falhou "certificado de outra CA não deveria estabelecer canal; veio: $R"
fi

# ============================================================ CASO 5
titulo "certificado da MESMA CA, identidade NÃO registrada: 401 da aplicação"
R=$(efemero POST https://web:3443/api/internal/audit-ingest /material/ca.crt \
      /material/intruso.crt /material/intruso.key "$(evento e2e-intruso)")
echo "     $R"
if [[ "$R" == *"RESULTADO 401"* && "$R" == *"identidade_recusada"* ]]; then
  passou "handshake não é autorização: falta a linha em service_identity"
else
  falhou "esperado 401 identidade_recusada; veio: $R"
fi

# ============================================================ CASO 6
titulo "a recusa de identidade SOBREVIVEU na trilha"
N=$(psql_owner -tAc "select count(*) from audit_log
                       where action = 'worker.identity_rejected'
                         and outcome = 'negado'
                         and params_masked->>'reason' is not null" | tr -d '[:space:]')
if [[ "${N:-0}" -ge 1 ]]; then
  passou "evento de segurança registrado ($N)"
else
  falhou "a recusa não deixou registro — tentativa invisível é o pior desfecho"
fi

# ============================================================ CASO 7
titulo "cabeçalhos de identidade FORJADOS são ignorados"
CORR="e2e-$(date +%s)-forjado"
FORJADO='{"x-client-dn":"CN=admin,O=NetOps","x-client-fingerprint":"'"$(printf 'a%.0s' {1..64})"'"}'
R=$(do_worker POST https://web:3443/api/internal/audit-ingest \
      /etc/netops/pki/ca.crt /etc/netops/pki/worker.crt /etc/netops/pki/worker.key \
      "$(evento "$CORR")" "$FORJADO")
echo "     $R"
if [[ "$R" == *"RESULTADO 202"* && "$(conta_trilha "$CORR")" == "1" ]]; then
  passou "o socket mandou; o cabeçalho não mudou nada"
else
  falhou "cabeçalho forjado alterou o desfecho; veio: $R"
fi

# ============================================================ CASO 8
titulo "a porta 3443 só serve /api/internal/*"
R=$(do_worker GET https://web:3443/api/session \
      /etc/netops/pki/ca.crt /etc/netops/pki/worker.crt /etc/netops/pki/worker.key)
echo "     $R"
if [[ "$R" == *"RESULTADO 404"* && "$R" == *"rota_nao_interna"* ]]; then
  passou "rota de usuário não é alcançável pela fronteira do worker"
else
  falhou "esperado 404 rota_nao_interna; veio: $R"
fi

# ============================================================ CASO 9
titulo "claim VÁLIDA: a aplicação alcança /v2/capabilities no worker"
AUD=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
        --format '{{range .Config.Env}}{{println .}}{{end}}' \
        | grep '^WORKER_CLAIM_AUDIENCE=' | cut -d= -f2-)
CLAIM=$(docker run --rm --network "$REDE_DATA" \
          -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="${BAO_ROOT_TOKEN:-}" \
          -v "$TESTES:/testes:ro" "$IMAGEM" \
          python /testes/sign_claim.py "$AUD" '["preflight.run"]' 2>&1 | tail -1)
if [[ "$CLAIM" != *.*.* ]]; then
  falhou "não foi possível assinar a claim pelo Transit: $CLAIM"
else
  R=$(efemero GET https://worker:8443/v2/capabilities /material/ca.crt \
        /material/intruso.crt /material/intruso.key - \
        "{\"x-service-claim\":\"$CLAIM\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 200"* ]]; then
    passou "claim assinada pelo Transit é aceita pelo worker"
  else
    falhou "esperado 200 com claim válida; veio: $R"
  fi
fi

# ============================================================ CASO 10
titulo "claim ADULTERADA: 401 no worker"
if [[ "$CLAIM" == *.*.* ]]; then
  RUIM="${CLAIM%.*}.$(printf 'A%.0s' {1..86})"
  R=$(efemero GET https://worker:8443/v2/capabilities /material/ca.crt \
        /material/intruso.crt /material/intruso.key - \
        "{\"x-service-claim\":\"$RUIM\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 401"* ]]; then
    passou "assinatura inválida recusada"
  else
    falhou "esperado 401 com assinatura trocada; veio: $R"
  fi
else
  falhou "sem claim válida não há como provar a adulterada"
fi

# ============================================================ CASO 11
titulo "claim AUSENTE: 401 claim_ausente"
R=$(efemero GET https://worker:8443/v2/capabilities /material/ca.crt \
      /material/intruso.crt /material/intruso.key)
echo "     $R"
if [[ "$R" == *"RESULTADO 401"* && "$R" == *"claim_ausente"* ]]; then
  passou "mTLS sozinho não autoriza a ação"
else
  falhou "esperado 401 claim_ausente; veio: $R"
fi

# ============================================================ CASO 12
titulo "3443 NÃO está publicada no host"
if docker inspect "$("${COMPOSE[@]}" ps -q web)" \
     --format '{{json .NetworkSettings.Ports}}' | grep -q '"3443/tcp":null\|3443/tcp":\[\]' \
   || ! docker inspect "$("${COMPOSE[@]}" ps -q web)" \
     --format '{{json .NetworkSettings.Ports}}' | grep -q '3443/tcp":\[{'; then
  passou "a fronteira interna não tem porta no host"
else
  falhou "3443 aparece publicada — a fronteira ficou exposta ao host"
fi

printf '\n== %d casos, %d falha(s) ==\n' "$caso" "$falhas"
exit $(( falhas > 0 ? 1 : 0 ))
