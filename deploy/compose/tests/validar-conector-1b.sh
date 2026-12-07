#!/usr/bin/env bash
# T333 · Validação PONTA A PONTA da verificação de conector (SC-017, FR-028).
#
# O que só este arquivo prova, e nenhum teste fora da VM prova:
#
#   1. A rota de verificação do worker exige mTLS: sem certificado de cliente,
#      o handshake é recusado antes de qualquer rota ser alcançada.
#   2. Ela exige claim, e exige claim COM `connector.check` — a fronteira
#      decide, e não o corpo do pedido.
#   3. Ela exige escopo de TENANT na claim assinada: uma claim de sistema é
#      recusada, porque verificaria um conector sem dono identificado.
#   4. O segredo atravessa por esse canal e o worker alcança um conector
#      simulado por HTTPS real, classificando o desfecho pelo comportamento
#      dele — não por injeção de erro no código.
#   5. O erro volta sanitizado, e a fronteira da ADR-0010 continua de pé: o
#      worker segue sem alcançar o cofre e o banco.
#
# Provar isso com processos locais e HTTP comum provaria outra coisa e a
# chamaria pelo nome certo — que é "outra coisa".
#
# Pré-requisitos (o script cobra e para, em vez de adivinhar):
#   ./pki/issue.sh
#   ./openbao/bootstrap-transit.sh ./claim-keys
#   docker compose -f docker-compose.yml -f docker-compose.testes.yml up -d
#
# Uso:  deploy/compose/tests/validar-conector-1b.sh
set -uo pipefail

cd "$(dirname "$0")"
COMPOSE=(docker compose -f ../docker-compose.yml -f ../docker-compose.testes.yml)
PKI="$(cd ../pki && pwd)"
TESTES="$(pwd)"

falhas=0 caso=0
titulo() { caso=$((caso+1)); printf '\n[%02d] %s\n' "$caso" "$*"; }
passou() { printf '     PASSOU  %s\n' "$*"; }
falhou() { printf '     FALHOU  %s\n' "$*"; falhas=$((falhas+1)); }

exigir() {
  if ! "$@" >/dev/null 2>&1; then
    printf 'PRÉ-REQUISITO AUSENTE: %s\n' "$*" >&2
    exit 2
  fi
}

echo "== preparo =="
exigir test -f "$PKI/ca.crt"
exigir test -f "$PKI/app.crt"

# Endereço FIXO do conector simulado (docker-compose.testes.yml). Ele precisa
# casar com o SAN do certificado E com a allowlist do host — três lugares, e a
# divergência entre eles é silenciosa.
# O worker alcança o simulado pelo gateway da própria bridge, na porta
# publicada — ver o cabeçalho de `docker-compose.testes.yml` para a razão
# (proteção do Docker 29 contra roteamento direto para IP de contêiner).
IP_SIMULADO=172.31.241.1
PORTA_SIMULADO=18443

# Certificado do conector simulado, emitido pela CA da INSTALAÇÃO. Um
# autoassinado provaria `erro_tls` em todos os casos e esconderia os outros seis
# estados atrás de uma falha de cadeia.
if [[ ! -f "$PKI/simulador.crt" ]]; then
  echo "     emitindo certificado do conector simulado"
  ( cd "$PKI"
    openssl req -newkey rsa:2048 -sha256 -nodes \
      -keyout simulador.key -out simulador.csr \
      -subj "/O=NetOps/OU=Simulado/CN=simulador" 2>/dev/null
    # Arquivo de extensões em disco, e não substituição de processo: sob `sudo`
    # o descritor de `<(...)` pertence ao shell chamador e o openssl do root não
    # o enxerga. O sintoma é um `.crt` que simplesmente não aparece.
    # `IP:` no SAN, e não só `DNS:`. O simulado vive numa rede separada (a do
    # "cliente"), e o worker não é ligado a ela: o nome não resolve de lá, e o
    # alcance é por endereço — como seria com a rede de um cliente de verdade.
    # Sem o IP no SAN, TODOS os estados virariam `erro_tls` e o teste provaria
    # apenas que a validação de nome funciona.
    printf 'subjectAltName=DNS:simulador,IP:%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$IP_SIMULADO" > simulador.ext
    # A chave da CA é 600 e pertence a root (`issue.sh` roda com sudo).
    sudo -n openssl x509 -req -in simulador.csr -CA ca.crt -CAkey ca.key \
      -CAcreateserial -out simulador.crt -days 365 -sha256 -extfile simulador.ext
    sudo -n rm -f simulador.csr simulador.ext
    sudo -n chmod 644 simulador.crt simulador.key )
  [[ -s "$PKI/simulador.crt" ]] || { echo "não foi possível emitir o certificado do simulado" >&2; exit 2; }
fi

# ---------------------------------------------------------------- a POLÍTICA
#
# Esta validação agora EXIGE o isolamento aplicado, e a inversão é o ponto de
# T334. Até 2026-08-30 ela rodava com a `DOCKER-USER` vazia e passava; a
# política, se ligada, teria bloqueado o incremento inteiro (B-018).
#
# Hoje é o contrário, e por uma razão de mecanismo: `DOCKER-USER` é avaliada
# ANTES de `DOCKER-ISOLATION-STAGE-1`, que descarta tráfego entre bridges. Sem a
# política, o worker não alcança a rede do conector — o Docker o impede. É a
# regra `permite-conector` que abre o caminho, e só para o CIDR e a porta que a
# allowlist administrativa nomeia.
#
# Uma validação que roda sem a política prova o produto num ambiente que não é o
# de produção, e chama isso de aprovado.
POLITICA="../../host-firewall/netops-isolation.sh"
ALLOWLIST_VAL="$(cd ../../host-firewall/tests && pwd)/allowlist-validacao.conf"
echo "     aplicando a política de isolamento (allowlist de validação)"
if ! sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >/dev/null 2>&1; then
  echo "não foi possível aplicar a política de isolamento — este teste a exige" >&2
  sudo -n NETOPS_ALLOWLIST_FILE="$ALLOWLIST_VAL" "$POLITICA" apply >&2 || true
  exit 2
fi

echo "     subindo o Compose com a sobreposição de validação"
"${COMPOSE[@]}" up -d --build >/dev/null 2>&1
for tentativa in $(seq 1 15); do
  pronto=1
  for s in web worker simulador; do
    [[ -n "$("${COMPOSE[@]}" ps -q "$s" 2>/dev/null)" ]] || pronto=0
  done
  [[ $pronto -eq 1 ]] && break
  sleep 2
done
for s in web worker simulador; do
  [[ -n "$("${COMPOSE[@]}" ps -q "$s" 2>/dev/null)" ]] \
    || { echo "serviço $s não subiu" >&2; "${COMPOSE[@]}" logs --tail 20 "$s" >&2; exit 2; }
done

REDE_EDGE=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
  --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' | grep edge | head -1)
REDE_DATA=$(docker inspect "$("${COMPOSE[@]}" ps -q web)" \
  --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' | grep data | head -1)
IMAGEM=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" --format '{{.Config.Image}}')
AUD=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
        --format '{{range .Config.Env}}{{println .}}{{end}}' \
        | grep '^WORKER_CLAIM_AUDIENCE=' | cut -d= -f2-)
echo "     rede edge: $REDE_EDGE | imagem: $IMAGEM"

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
chmod 755 "$TMP"
# A APLICAÇÃO é quem fala com o worker neste fluxo: o par apresentado é o dela.
cp "$PKI/ca.crt" "$PKI/app.crt" "$PKI/app.key" "$TMP/"
chmod 644 "$TMP"/*

efemero() {
  docker run --rm --network "$REDE_EDGE" \
    -v "$TMP:/material:ro" -v "$TESTES:/testes:ro" \
    "$IMAGEM" python /testes/mtls_client.py "$@" 2>&1 | tail -1
}

assinar() {  # assinar '<acoes-json>' '<escopo-json ou ->'
  docker run --rm --network "$REDE_DATA" \
    -e BAO_ADDR=http://openbao:8200 -e BAO_TOKEN="${BAO_ROOT_TOKEN:-}" \
    -v "$TESTES:/testes:ro" "$IMAGEM" \
    python /testes/sign_claim.py "$AUD" "$1" "$2" 2>&1 | tail -1
}

# Escopo fictício: o worker valida a PRESENÇA e a assinatura do escopo, não a
# existência da organização — ele não alcança o banco, e não deve alcançar.
# `org_id`/`environment_id`: o formato do fio, como `probe-v2.yaml` declara.
ESCOPO='{"org_id":"11111111-1111-1111-1111-111111111111","environment_id":"22222222-2222-2222-2222-222222222222"}'
DESTINO="https://$IP_SIMULADO:$PORTA_SIMULADO"
CORPO() { printf '{"kind":"nautobot","base_url":"%s","secret":"%s","timeout_ms":5000}' \
            "$DESTINO" "${1:-token-do-simulado}"; }

# ============================================================ CASO 1
titulo "SEM certificado de cliente: recusado no handshake, antes da rota"
R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt - - "$(CORPO)")
echo "     $R"
if [[ "$R" == *"TLS_RECUSADO"* ]]; then
  passou "o canal barra antes de a rota existir para o chamador"
else
  falhou "esperado TLS_RECUSADO; veio: $R"
fi

# ============================================================ CASO 2
titulo "COM mTLS, SEM claim: 401"
R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
      /material/app.crt /material/app.key "$(CORPO)")
echo "     $R"
if [[ "$R" == *"RESULTADO 401"* && "$R" == *"claim_ausente"* ]]; then
  passou "atravessar o handshake não é ser autorizado"
else
  falhou "esperado 401 claim_ausente; veio: $R"
fi

# ============================================================ CASO 3
titulo "claim SEM \`connector.check\`: 403"
CLAIM_LEITURA=$(assinar '["preflight.run"]' "$ESCOPO")
if [[ "$CLAIM_LEITURA" != *.*.* ]]; then
  falhou "não foi possível assinar a claim: $CLAIM_LEITURA"
else
  R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
        /material/app.crt /material/app.key "$(CORPO)" \
        "{\"x-service-claim\":\"$CLAIM_LEITURA\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 403"* ]]; then
    passou "verificar é permissão PRÓPRIA — não vem junto de outra ação"
  else
    falhou "esperado 403; veio: $R"
  fi
fi

# ============================================================ CASO 4
titulo "claim de SISTEMA (sem escopo): 403 — conector é de um tenant"
CLAIM_SISTEMA=$(assinar '["connector.check"]' '-')
if [[ "$CLAIM_SISTEMA" != *.*.* ]]; then
  falhou "não foi possível assinar a claim de sistema: $CLAIM_SISTEMA"
else
  R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
        /material/app.crt /material/app.key "$(CORPO)" \
        "{\"x-service-claim\":\"$CLAIM_SISTEMA\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 403"* && "$R" == *"escopo_de_tenant_exigido"* ]]; then
    passou "verificar um conector sem dono identificado é recusado"
  else
    falhou "esperado 403 escopo_de_tenant_exigido; veio: $R"
  fi
fi

# ============================================================ CASO 5
titulo "destino NÃO cifrado: 400, antes de o segredo sair"
CLAIM=$(assinar '["connector.check"]' "$ESCOPO")
if [[ "$CLAIM" != *.*.* ]]; then
  falhou "não foi possível assinar a claim: $CLAIM"
else
  R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
        /material/app.crt /material/app.key \
        "{\"kind\":\"nautobot\",\"base_url\":\"http://$IP_SIMULADO:$PORTA_SIMULADO\",\"secret\":\"x\",\"timeout_ms\":5000}" \
        "{\"x-service-claim\":\"$CLAIM\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 400"* && "$R" == *"destino_nao_cifrado"* ]]; then
    passou "a credencial não sai por canal em texto claro"
  else
    falhou "esperado 400 destino_nao_cifrado; veio: $R"
  fi
fi

# ============================================================ CASOS 6..10
# A VERIFICAÇÃO ATRAVESSA: claim válida, segredo pelo canal mTLS, e o worker
# alcança o conector simulado por HTTPS real.
for par in "ok:disponivel" "401:falha_autenticacao" "403:autorizacao_insuficiente" \
           "lixo:resposta_invalida" "antigo:resposta_invalida"; do
  caminho="${par%%:*}"; esperado="${par##*:}"
  titulo "verificação atravessa a fronteira: /$caminho → $esperado"
  CLAIM=$(assinar '["connector.check"]' "$ESCOPO")
  R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
        /material/app.crt /material/app.key \
        "{\"kind\":\"nautobot\",\"base_url\":\"$DESTINO/$caminho\",\"secret\":\"token-do-simulado\",\"timeout_ms\":5000}" \
        "{\"x-service-claim\":\"$CLAIM\"}")
  echo "     $R"
  if [[ "$R" == *"RESULTADO 200"* && "$R" == *"\"$esperado\""* ]]; then
    passou "estado classificado pelo COMPORTAMENTO do serviço"
  else
    falhou "esperado 200 com estado $esperado; veio: $R"
  fi
done

# ============================================================ CASO 11
titulo "o erro que volta NÃO carrega segredo, cabeçalho nem caminho interno"
CLAIM=$(assinar '["connector.check"]' "$ESCOPO")
R=$(efemero POST https://worker:8443/v2/connector-check /material/ca.crt \
      /material/app.crt /material/app.key \
      "{\"kind\":\"nautobot\",\"base_url\":\"$DESTINO/401\",\"secret\":\"segredo-que-nao-pode-vazar\",\"timeout_ms\":5000}" \
      "{\"x-service-claim\":\"$CLAIM\"}")
echo "     $R"
vazou=0
for fragmento in "segredo-que-nao-pode-vazar" "Token " "/opt/" "settings.py"; do
  [[ "$R" == *"$fragmento"* ]] && vazou=1
done
# O estado esperado entra na condição: sem ele, um `indisponivel` — que não tem
# corpo nenhum para vazar — passaria como prova de sanitização. Foi o que
# aconteceu quando o simulado mudou de rede e este caso continuou verde.
if [[ "$R" == *"RESULTADO 200"* && "$R" == *"falha_autenticacao"* && $vazou -eq 0 ]]; then
  passou "o corpo do conector foi sanitizado na ORIGEM, no processo do worker"
else
  falhou "conteúdo do conector atravessou a fronteira"
fi

# ============================================================ CASO 12
titulo "a fronteira da ADR-0010 continua de pé: worker sem cofre e sem banco"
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
if [[ $sem_alcance -eq 1 ]]; then
  passou "o 1B não abriu caminho do worker para cofre nem banco"
else
  falhou "a fronteira caiu — o worker alcança um serviço que não deveria"
fi

echo
printf '== %d casos, %d falha(s) ==\n' "$caso" "$falhas"
[[ $falhas -eq 0 ]] || exit 1
