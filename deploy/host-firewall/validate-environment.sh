#!/usr/bin/env bash
# Validação de ponta a ponta do isolamento do worker (T192).
#
# Sobe o Compose REAL, aplica a política nftables do host, prova o bloqueio por
# NOME e por ENDEREÇO IP, mede a interação Docker x nftables, e DESFAZ TUDO —
# inclusive quando falha no meio.
#
# A limpeza não é cortesia. Regra de firewall órfã num host de validação vira
# regra órfã num host de produção assim que alguém copiar o procedimento.
#
# Uso:   ./validate-environment.sh            valida e limpa
#        ./validate-environment.sh --manter   valida e NÃO limpa (diagnóstico)
#        ./validate-environment.sh --limpar   só limpa (após um --manter)
set -uo pipefail

cd "$(dirname "$0")"
RAIZ="$(cd ../.. && pwd)"
COMPOSE_DIR="$RAIZ/deploy/compose"
COMPOSE=(docker compose -f "$COMPOSE_DIR/docker-compose.yml")
POLITICA="./netops-isolation.sh"   # regras vivem na chain DOCKER-USER (ADR-0010)
EVID="$RAIZ/.validacao-isolamento.log"   # ignorado pelo git
MANTER=0
falhas=0

etapa() { printf '\n== %s ==\n' "$*" | tee -a "$EVID"; }
passou() { printf '  PASSOU  %s\n' "$*" | tee -a "$EVID"; }
falhou() { printf '  FALHOU  %s\n' "$*" | tee -a "$EVID"; falhas=$((falhas+1)); }
nota()   { printf '          %s\n' "$*" | tee -a "$EVID"; }
die()    { printf 'ERRO: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- limpeza
limpar() {
  local saida=$?
  printf '\n== Limpeza ==\n'
  if [[ $MANTER -eq 1 && $saida -eq 0 ]]; then
    printf '  --manter: ambiente preservado. Rode "%s --limpar" quando terminar.\n' "$0"
    return 0
  fi

  # 1. contêineres e volumes
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 \
    && printf '  OK  contêineres e volumes removidos\n' \
    || printf '  AVISO  falha ao remover contêineres — verifique com "docker compose ps"\n'

  # 2. política de isolamento: remove APENAS as regras com o comentário
  #    `netops-isolation:` na chain DOCKER-USER. Nunca esvazia a chain, nunca
  #    executa flush — regra de outro projeto e firewall do host ficam intactos.
  if sudo "$POLITICA" remove; then
    printf '  OK  regras de netops-isolation removidas\n'
  else
    printf '  ATENÇÃO  falha ao remover as regras — REGRA ÓRFÃ NO HOST\n' >&2
    printf '           remova à mão: sudo %s remove\n' "$POLITICA" >&2
    saida=1
  fi

  # 3. material criptográfico e credenciais gerados para a validação
  rm -f "$COMPOSE_DIR/.env"
  rm -f "$COMPOSE_DIR/pki/"{ca.crt,ca.key,ca.srl,app.crt,app.key,worker.crt,worker.key}
  printf '  OK  .env, chaves e certificados apagados\n'

  # 4. confirmação: o host voltou ao estado anterior
  if sudo iptables -S DOCKER-USER | grep -q -- 'netops-isolation:'; then
    printf '  FALHA DE LIMPEZA: ainda há regras de netops-isolation carregadas\n' >&2; saida=1
  else
    printf '  OK  nenhuma regra de netops-isolation residual\n'
  fi

  # 5. o que a limpeza NÃO remove, por decisão de 2026-08-27:
  #    br_netfilter e o sysctl que o acompanha são CONFIGURAÇÃO DO HOST
  #    homologado, não artefato de teste. Removê-los faria a próxima validação
  #    falhar por pré-condição, e o host deixaria de ser o que foi homologado.
  printf '  --  preservados (configuração do host, não artefato):\n'
  printf '      /etc/modules-load.d/netops-br_netfilter.conf\n'
  printf '      /etc/sysctl.d/99-netops-bridge.conf\n'
  printf '      bridge-nf-call-iptables = %s\n' "$(cat /proc/sys/net/bridge/bridge-nf-call-iptables 2>/dev/null || echo '?')" 
  printf '\n  Evidências em: %s\n' "$EVID"
  exit $saida
}

case "${1:-}" in
  --manter) MANTER=1 ;;
  --limpar) trap - EXIT; limpar ;;
  "")       ;;
  *)        die "uso: $0 [--manter|--limpar]" ;;
esac

# ---------------------------------------------------------------- pré-checagem
[[ "$(uname -s)" == "Linux" ]] || die "ambiente não homologado: rode no host Linux de validação (ver ENVIRONMENT.md)"
[[ -r /etc/os-release ]]     || die "/etc/os-release ausente — distribuição não identificável"
# shellcheck disable=SC1091
. /etc/os-release
case "${ID:-}:${VERSION_ID%%.*}" in
  ubuntu:2[2-9]|ubuntu:[3-9][0-9]) HOMOLOGADA="$PRETTY_NAME" ;;
  debian:1[2-9]|debian:[2-9][0-9]) HOMOLOGADA="$PRETTY_NAME" ;;
  *) die "distribuição '${ID:-?} ${VERSION_ID:-?}' não homologada — use Ubuntu Server 22.04+ ou Debian 12" ;;
esac
command -v nft >/dev/null    || die "nftables ausente"
command -v docker >/dev/null || die "Docker ausente"
sudo -n true 2>/dev/null     || die "sudo sem TTY não configurado — rode bootstrap-host.sh"

: > "$EVID"
printf 'Validação de isolamento — %s\nhost: %s\ndistro: %s\n' "$(date -Is)" "$(uname -a)" "$HOMOLOGADA" >> "$EVID"
# Estado do firewall do host ANTES de qualquer mudança: é o retrato ao qual
# comparar depois, e a evidência de que a limpeza devolveu a máquina intacta.
{ echo "--- ufw status (antes) ---"; sudo ufw status verbose 2>&1 || echo "ufw ausente"
  echo "--- nft ruleset (antes) ---"; sudo nft list ruleset 2>&1
  echo "--- iptables -S (antes) ---"; sudo iptables -S 2>&1 || true
} >> "$EVID"
trap limpar EXIT INT TERM

# ---------------------------------------------------------------- 1. PKI
etapa "1. PKI interna (antes de subir)"
./../compose/pki/issue.sh >>"$EVID" 2>&1 && passou "cadeia emitida e validada" || { falhou "emissão da PKI"; exit 1; }

# ---------------------------------------------------------------- 2. .env
etapa "2. Credenciais descartáveis desta validação"
# Geradas aqui, nunca reaproveitadas, apagadas na limpeza. Nada disso é versionado.
umask 077
{
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
  echo "APP_DB_PASSWORD=$(openssl rand -hex 24)"
  echo "BAO_ROOT_TOKEN=$(openssl rand -hex 24)"
  echo "BAO_APP_TOKEN=$(openssl rand -hex 24)"
} > "$COMPOSE_DIR/.env"
# O host de validação costuma receber o projeto por cópia (rsync sem .git), e
# `git check-ignore` só responde dentro de um repositório. Onde ele responde, é
# a verificação boa; onde não, cai para a regra textual do .gitignore — jamais
# passa em silêncio, porque um .env versionado é o tipo de erro que só aparece
# depois de já ter acontecido.
if git -C "$RAIZ" rev-parse --git-dir >/dev/null 2>&1; then
  git -C "$RAIZ" check-ignore -q "$COMPOSE_DIR/.env" \
    && passou ".env gerado e IGNORADO pelo git" \
    || { falhou ".env NÃO está ignorado — não prossiga"; exit 1; }
elif grep -qE '^\.env$|^\.env\b' "$RAIZ/.gitignore" 2>/dev/null; then
  passou ".env coberto por regra do .gitignore (cópia sem repositório git)"
else
  falhou ".env não está coberto pelo .gitignore — não prossiga"; exit 1
fi

# ---------------------------------------------------------------- 3. redes
etapa "3. Redes com bridges nomeadas (sem iniciar serviços)"
"${COMPOSE[@]}" up --no-start >>"$EVID" 2>&1
for br in netops-data0 netops-edge0; do
  ip link show "$br" >/dev/null 2>&1 && passou "bridge $br presente" || falhou "bridge $br ausente"
done

# ---------------------------------------------------------------- 4. política
etapa "4. Política de isolamento — deve aplicar e validar"
if sudo ./apply.sh >>"$EVID" 2>&1; then
  passou "apply.sh aplicou e validou a política"
else
  falhou "apply.sh recusou — FALHA FECHADA funcionando; a instalação não deve subir"
  exit 1
fi

# ---------------------------------------------------------------- 5. Docker x nftables
etapa "5. Interação UFW x Docker x nftables — a medição que motivou este host"
if command -v ufw >/dev/null && sudo ufw status 2>/dev/null | head -1 | grep -qi active; then
  nota "UFW ATIVO — as regras dele e as nossas coexistem; os testes abaixo decidem se o bloqueio vale"
fi
sudo iptables -S DOCKER-USER >> "$EVID" 2>&1
sudo nft -a list ruleset 2>/dev/null | grep -cE 'DOCKER|docker' >/dev/null && \
  nota "regras do Docker presentes no ruleset — coexistência é o que os testes abaixo decidem"
nota "detalhes completos do ruleset registrados em $EVID"
sudo nft -a list ruleset >> "$EVID" 2>&1

# ---------------------------------------------------------------- 6. serviços
etapa "6. Subindo os quatro serviços"
"${COMPOSE[@]}" up -d >>"$EVID" 2>&1
sleep 5
"${COMPOSE[@]}" ps >> "$EVID" 2>&1
for s in postgres openbao web worker; do
  [[ -n "$("${COMPOSE[@]}" ps -q "$s" 2>/dev/null)" ]] && passou "$s de pé" || falhou "$s não subiu"
done

# ---------------------------------------------------------------- 7. isolamento
etapa "7. Isolamento — por NOME e por ENDEREÇO IP"
if ./tests/test_isolation.sh 2>&1 | tee -a "$EVID" | grep -q 'Isolamento provado'; then
  passou "test_isolation.sh: bloqueio provado por nome E por IP"
else
  falhou "test_isolation.sh reprovou — ISOLAMENTO NÃO PROVADO"
fi

# ---------------------------------------------------------------- 8. postura do worker
etapa "8. Postura do contêiner do worker"
uid=$("${COMPOSE[@]}" exec -T worker id -u 2>/dev/null | tr -d '\r')
[[ "$uid" == "10001" ]] && passou "worker roda como uid $uid (não-root)" || falhou "uid inesperado: '$uid'"

caps=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" --format '{{.HostConfig.CapAdd}}' 2>/dev/null)
[[ "$caps" == "[]" || "$caps" == "<no value>" ]] && passou "nenhuma capability adicionada (sem NET_ADMIN)" || falhou "capabilities: $caps"

if "${COMPOSE[@]}" exec -T worker env | grep -qiE 'postgres|database|_db|bao|vault'; then
  falhou "worker tem variável de banco ou cofre no ambiente"
else
  passou "worker sem variável de banco e sem variável de cofre"
fi

if "${COMPOSE[@]}" exec -T worker nft list ruleset >/dev/null 2>&1; then
  falhou "worker CONSEGUE ler o ruleset — ele não deveria alcançar nftables"
else
  passou "worker não altera nem lê a política que o contém"
fi

# ---------------------------------------------------------------- 9. suíte
etapa "9. Suíte de integração no ambiente homologado"
# `--reporter=verbose`: o nome do teste que declara o ambiente só aparece na
# saída detalhada, e é nele que está a distinção entre "verifiquei e passou" e
# "não verifiquei". Com o reporter padrão o script procurava uma string que
# nunca seria impressa, e reprovava uma suíte que tinha passado.
# `pnpm run <script> -- <arg>` repassa o "--" LITERAL ao vitest, que o trata
# como caminho e ignora o reporter. `pnpm exec` chama o binário direto e os
# argumentos chegam como argumentos.
saida_vitest=$(cd "$RAIZ" && pnpm --filter web exec vitest run tests/integration --reporter=verbose 2>&1)
printf '%s\n' "$saida_vitest" >> "$EVID"
if grep -qE 'Tests +[0-9]+ passed' <<<"$saida_vitest" && ! grep -q 'FAIL' <<<"$saida_vitest"; then
  passou "suíte de integração passou ($(grep -oE 'Tests +[0-9]+ passed[^)]*' <<<"$saida_vitest" | tail -1))"
  # Duas evidências independentes de que os casos de isolamento RODARAM, em vez
  # de terem sido pulados: o rótulo do teste de ambiente e a ausência de
  # "skipped" na contagem. Uma suíte verde por não ter executado nada é o
  # desfecho que este roteiro existe para não produzir.
  if grep -q 'ambiente HOMOLOGADO' <<<"$saida_vitest" \
     && ! grep -qE 'Tests .*skipped' <<<"$saida_vitest"; then
    passou "vitest reconheceu o ambiente como homologado e exercitou os casos de isolamento"
  else
    falhou "os casos de isolamento não foram exercitados (ambiente não homologado ou testes pulados)"
  fi
else
  falhou "suíte de integração não concluiu ou teve falhas"
fi

# ---------------------------------------------------------------- resultado
etapa "Resultado"
if [[ $falhas -eq 0 ]]; then
  printf '  Isolamento PROVADO em ambiente homologado. T188 pode ser aceita.\n' | tee -a "$EVID"
  exit 0
else
  printf '  %d verificação(ões) falharam. T188 NÃO é aceita.\n' "$falhas" | tee -a "$EVID"
  exit 1
fi
