#!/usr/bin/env bash
# Teste de aceitação do isolamento do worker (T188, ADR-0010).
#
# Doze casos. Os de número 3 e 4 são a razão deste arquivo existir: em
# 2026-08-27 a validação foi dada por boa verificando só o NOME DNS, e a conexão
# por ENDEREÇO IP conectava nos dois. Um teste que só olha o nome dá por
# resolvida uma garantia que não existe.
#
# Os casos 7 a 12 cobrem a convivência: numa máquina que é de alguém, uma
# política que duplica regra, falha ao limpar ou apaga configuração de terceiro
# é defeito — mesmo que bloqueie o que devia bloquear.
set -uo pipefail

cd "$(dirname "$0")"
adiados=0
# A sobreposição de validação entra quando existe, e a razão é o caso 6h: o
# conector simulado só sobe com ela, e sem ele o caso do destino AUTORIZADO fica
# adiado — provando que a política nega, sem nunca provar que ela permite. Uma
# fronteira testada só pelo lado da recusa aprovaria uma política que nega tudo.
COMPOSE=(docker compose -f ../../compose/docker-compose.yml)
[[ -f ../../compose/docker-compose.testes.yml ]] \
  && COMPOSE+=(-f ../../compose/docker-compose.testes.yml)
POLITICA="../netops-isolation.sh"

# Allowlist de VALIDAÇÃO. O arquivo de operação nasce vazio e continua vazio: um
# teste que edita a política do host é um teste que pode deixá-la aberta ao
# falhar no meio.
export NETOPS_ALLOWLIST_FILE="${NETOPS_ALLOWLIST_FILE:-$(pwd)/allowlist-validacao.conf}"

# `sudo` não repassa ambiente. Toda invocação da política precisa carregar o
# arquivo explicitamente, senão o teste mede uma allowlist e a política aplica
# outra — divergência que passaria como "tudo verde".
politica() { sudo NETOPS_ALLOWLIST_FILE="$NETOPS_ALLOWLIST_FILE" "$POLITICA" "$@"; }
TAG="netops-isolation"
CHAIN="DOCKER-USER"
# A bridge do worker, como a política a nomeia. Lida daqui e não redefinida à
# mão: se o nome mudar no `netops-isolation.sh` e não aqui, os casos de escopo
# passariam a medir uma interface que a política não usa.
EDGE=$(grep -m1 '^EDGE=' ../netops-isolation.sh | cut -d'"' -f2)
[[ -n "$EDGE" ]] || { echo "não foi possível ler EDGE da política" >&2; exit 2; }
falhas=0 caso=0

titulo() { caso=$((caso+1)); printf '\n[%02d] %s\n' "$caso" "$*"; }
passou() { printf '     PASSOU  %s\n' "$*"; }
falhou() { printf '     FALHOU  %s\n' "$*"; falhas=$((falhas+1)); }

# Conta as regras do projeto nas DUAS chains: desde T334 a política também vive
# no INPUT, e contar só a DOCKER-USER faria o rollback parecer completo com
# metade das regras ainda no host.
conta_nossas() {
  local n=0 c
  for c in "$CHAIN" INPUT; do
    n=$((n + $(sudo iptables -S "$c" 2>/dev/null | grep -c -- "$TAG:" || true)))
  done
  echo "$n"
}
conta_terceiros(){ sudo iptables -S "$CHAIN" | grep -- "-A $CHAIN" | grep -vc -- "$TAG:" || true; }

ip_de() {
  local id; id=$("${COMPOSE[@]}" ps -q "$1" 2>/dev/null | head -1)
  [[ -z "$id" ]] && return 0
  docker inspect "$id" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}'
}

tenta() {
  "${COMPOSE[@]}" exec -T worker python - "$1" "$2" <<'PY'
import socket, sys
s = socket.socket(); s.settimeout(5)
try:
    s.connect((sys.argv[1], int(sys.argv[2]))); print("CONECTOU")
except socket.gaierror: print("BLOQUEADO:dns")
except Exception as e: print(f"BLOQUEADO:{type(e).__name__}")
finally: s.close()
PY
}

# ---------------------------------------------------------- 1 e 2 · por nome
for alvo in "postgres 5432" "openbao 8200"; do
  set -- $alvo
  titulo "$1:$2 por NOME DNS deve ser inalcançável"
  r=$(tenta "$1" "$2")
  [[ "$r" == BLOQUEADO* ]] && passou "$r" || falhou "$r (esperado BLOQUEADO)"
done

# ---------------------------------------------------------- 3 e 4 · por IP
for servico in postgres openbao; do
  porta=$([[ "$servico" == postgres ]] && echo 5432 || echo 8200)
  titulo "$servico por ENDEREÇO IP deve ser inalcançável  <- o caso que motivou T187"
  ip=$(ip_de "$servico")
  if [[ -z "$ip" ]]; then falhou "$servico sem IP — está de pé?"; continue; fi
  r=$(tenta "$ip" "$porta")
  case "$r" in
    BLOQUEADO:dns) falhou "$ip:$porta recusou por DNS num teste por IP — teste quebrado" ;;
    BLOQUEADO*)
      # De QUEM veio o bloqueio importa para o diagnóstico. No Linux com Docker
      # Engine, o isolamento entre bridges (hook raw prerouting) age ANTES da
      # DOCKER-USER, e nossa regra fica com contador zero. Isso é esperado e
      # está no ADR-0010 — a política da Renove é a segunda linha aqui.
      c=$(sudo iptables -L "$CHAIN" -n -v | awk -v t="$TAG:nega-dados" '$0 ~ t {print $1; exit}')
      if [[ "${c:-0}" -gt 0 ]]; then
        passou "$ip:$porta -> $r (bloqueado pela política da Renove; contador=$c)"
      else
        passou "$ip:$porta -> $r (bloqueado pelo isolamento de bridges do Docker; nossa regra é 2ª linha — ADR-0010)"
      fi ;;
    *)             falhou "$ip:$porta -> $r  ISOLAMENTO FURADO" ;;
  esac
done

# ---------------------------------------------------------- 5 · destino permitido
titulo "web:3443 deve continuar alcançável"
# Porta fechada conta como alcance: prova que a rota existe e não foi cortada.
r=$(tenta web 3443)
[[ "$r" =~ ^(CONECTOU|BLOQUEADO:ConnectionRefusedError)$ ]] \
  && passou "$r (rota preservada)" || falhou "$r (a política cortou o único destino permitido)"

# ---------------------------------------------------------- 6 · established
titulo "conexão já estabelecida sobrevive à reaplicação da política"
#
# ADIADO de 2026-08-27 a 2026-08-31 "por T136". T136 — o listener mTLS em
# web:3443 — foi entregue no 1A.2, e a referência ficou para trás: o caso podia
# rodar e não rodava. Um adiamento cuja dependência já caiu é pior que um teste
# ausente, porque parece coberto.
#
# O que ele mede, e por que precisa do fluxo REAL: o worker abre a conexão para
# web:3443, a política é REMOVIDA e REAPLICADA no meio (o que um operador faz ao
# mudar a allowlist), e a conexão precisa sobreviver.
#
# A ida sozinha não provaria nada: pacotes worker->web casam `permite-web` pela
# porta de destino. É a VOLTA que depende de `established` — a resposta sai de
# 3443 para uma porta efêmera, não casa com nenhuma permissão, e cairia em
# `nega-intra`. Por isso o handshake TLS acontece DEPOIS da reaplicação, sobre o
# socket aberto ANTES: ele exige tráfego nos dois sentidos.
#
# NÃO usar web:3000 como equivalente: a 3000 é a interface do operador e não
# passa pela regra `permite-web`. Provar `established` num fluxo que não é o
# fluxo permitido seria provar outra coisa e chamá-la pelo nome errado.
saida_est=$(mktemp)
"${COMPOSE[@]}" exec -T worker python - > "$saida_est" 2>&1 <<'PYEST' &
import socket, ssl, sys, time
try:
    s = socket.create_connection(("web", 3443), timeout=10)
except Exception as e:
    print(f"FALHA_AO_ABRIR:{type(e).__name__}"); sys.exit(0)
print("ABERTA", flush=True)

# Janela em que o host remove e reaplica a política. A conexão já está em
# ESTABLISHED no conntrack; o que se mede é se ela continua utilizável.
time.sleep(8)

ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH, cafile="/etc/netops/pki/ca.crt")
ctx.load_cert_chain("/etc/netops/pki/worker.crt", "/etc/netops/pki/worker.key")
try:
    # O handshake exige ida E VOLTA. É a volta que depende de `established`.
    t = ctx.wrap_socket(s, server_hostname="web")
    print(f"SOBREVIVEU:{t.version()}")
    t.close()
except Exception as e:
    print(f"CORTADA:{type(e).__name__}")
PYEST
pid_est=$!
sleep 3
politica remove >/dev/null 2>&1
politica apply  >/dev/null 2>&1
wait "$pid_est" 2>/dev/null
r=$(tail -1 "$saida_est"); rm -f "$saida_est"
case "$r" in
  SOBREVIVEU:*) passou "$r (a conexão atravessou remoção e reaplicação)" ;;
  FALHA_AO_ABRIR:*) falhou "$r — não foi possível abrir a conexão para web:3443" ;;
  *) falhou "$r — cortar conexão em curso não isola nada, só quebra o autorizado" ;;
esac

# ---------------------------------------------------------- 6b · fronteira intra-bridge
titulo "worker alcança APENAS a porta da fronteira dentro da bridge"
# Depende de br_netfilter: sem ele, tráfego intra-bridge é comutado em camada 2,
# não passa pelo netfilter, e o worker alcança QUALQUER porta do web. Foi o
# buraco medido em 2026-08-27, com a regra `permite-web` inócua.
r3000=$(tenta web 3000)
case "$r3000" in
  CONECTOU) falhou "web:3000 CONECTOU — a política promete apenas 3443; br_netfilter está habilitado?" ;;
  *)        passou "web:3000 -> $r3000 (fora da fronteira, recusado)" ;;
esac

# ================================================== T334 · egress e allowlist
#
# Estes casos são a razão de B-018 existir. Até 2026-08-30 a política negava
# TODO egress e o 1B não funcionaria com ela ligada; a validação de conector
# passava porque a chain estava vazia. Agora o egress é permitido só para o que
# a allowlist administrativa do host nomeia — e é isso que se mede aqui.

autorizados() { grep -c '^[[:space:]]*destino[[:space:]]' "$NETOPS_ALLOWLIST_FILE" 2>/dev/null || echo 0; }

# ---------------------------------------------------------- 6c · egress NEGADO por padrão
titulo "destino FORA da allowlist é inalcançável (negação por padrão)"
# 198.51.100.1 é TEST-NET-2 (RFC 5737): reservado para documentação, nunca
# roteável. Se a política deixasse passar, a tentativa terminaria em timeout —
# e timeout NÃO conta como bloqueio aqui, porque não distingue "recusado pela
# política" de "rota inexistente". Por isso o caso exige a recusa explícita.
r=$(tenta 198.51.100.1 443)
case "$r" in
  CONECTOU) falhou "alcançou destino fora da allowlist" ;;
  BLOQUEADO:TimeoutError|BLOQUEADO:timeout)
    falhou "$r — timeout não prova recusa; a regra REJECT deveria responder de imediato" ;;
  *) passou "$r (recusado pela política, não por ausência de rota)" ;;
esac

# ---------------------------------------------------------- 6d · DNS restrito
titulo "DNS: o servidor DECLARADO passa, o não declarado é recusado"
# Até T334 a política liberava a porta 53 para QUALQUER destino — um canal de
# saída para qualquer host que atendesse em 53, que é o túnel mais antigo que
# existe.
#
# Os dois lados são medidos porque só o contraste prova a regra: o declarado
# atravessa e esgota o tempo (não há ninguém do outro lado, e não precisa
# haver); o não declarado é recusado na hora, pelo REJECT. Medir só a recusa
# deixaria passar uma política que nega TUDO, inclusive o que deveria permitir.
declarado=$(tenta 192.0.2.53 53)
recusado=$(tenta 198.51.100.53 53)
case "$recusado" in
  CONECTOU) falhou "alcançou resolvedor não declarado — a 53 continua aberta para qualquer um" ;;
  BLOQUEADO:TimeoutError|BLOQUEADO:timeout) falhou "$recusado — timeout não prova recusa" ;;
  *)
    case "$declarado" in
      BLOQUEADO:TimeoutError|BLOQUEADO:timeout|CONECTOU)
        passou "declarado -> $declarado (passou pela regra); não declarado -> $recusado (recusado)" ;;
      *) falhou "o resolvedor DECLARADO foi recusado ($declarado) — a restrição foi longe demais" ;;
    esac ;;
esac

# ---------------------------------------------------------- 6e · nomes internos seguem resolvendo
titulo "o nome dos serviços do Compose continua resolvendo"
# O resolvedor embutido do Docker responde em 127.0.0.11, DENTRO do namespace, e
# nunca atravessa a DOCKER-USER. Restringir a 53 não pode quebrá-lo — e este
# caso existe porque, se quebrasse, o sintoma apareceria longe daqui.
r=$(tenta web 3443)
case "$r" in
  BLOQUEADO:dns) falhou "o nome 'web' deixou de resolver — a restrição de DNS foi longe demais" ;;
  *) passou "$r (nome resolvido)" ;;
esac

# ---------------------------------------------------------- 6f · a fronteira do 1B
titulo "a aplicação alcança worker:8443 — o canal por onde a credencial viaja"
ip_worker=$(ip_de worker)
if [[ -z "$ip_worker" ]]; then
  falhou "worker sem IP — está de pé?"
else
  r=$("${COMPOSE[@]}" exec -T web node -e "
const net = require('node:net');
const s = net.connect(8443, '$ip_worker');
s.setTimeout(5000);
s.on('connect', () => { console.log('CONECTOU'); s.destroy(); });
s.on('timeout', () => { console.log('BLOQUEADO:timeout'); s.destroy(); });
s.on('error', (e) => console.log('BLOQUEADO:' + e.code));
" 2>&1 | tail -1)
  # Sem esta regra o 1B não funciona com a política ligada: `nega-intra` rejeita
  # tudo dentro da bridge que não seja a porta 3443.
  [[ "$r" == "CONECTOU" ]] && passou "$r" \
    || falhou "$r — a verificação de conector não atravessa com o isolamento ligado"
fi

# ---------------------------------------------------------- 6g · o worker NÃO alcança o web em 8443
titulo "o worker NÃO usa a fronteira da aplicação ao contrário"
# `permite-worker` é para a APLICAÇÃO alcançar o worker. Ela casa por porta de
# destino, então o worker também poderia usá-la para falar com o web na 8443 —
# se houvesse algo escutando ali. Não há, e este caso registra o fato para que
# abrir a 8443 no web um dia não passe despercebido.
r=$(tenta web 8443)
case "$r" in
  CONECTOU) falhou "web:8443 atendeu — a fronteira do 1B ficou bidirecional sem ninguém decidir" ;;
  *) passou "$r" ;;
esac

# ------------------------------------------- 6g2 · o HOST não é um destino livre
titulo "o worker NÃO alcança serviço do host fora da allowlist"
# O buraco que T334 fechou. `DOCKER-USER` é consultada no FORWARD, e FORWARD só
# vê o que o host ROTEIA — tráfego de contêiner para endereço do próprio host é
# INPUT. De 2026-08-27 a 2026-08-30 a política prometia "nenhuma saída" e o
# worker alcançava o SSH do host, medido em 172.31.241.1:22.
gw=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
  --format '{{range .NetworkSettings.Networks}}{{.Gateway}} {{end}}' | awk '{print $1}')
if [[ -z "$gw" ]]; then
  falhou "não foi possível descobrir o gateway do worker"
else
  r=$(tenta "$gw" 22)
  case "$r" in
    CONECTOU) falhou "alcançou o SSH do host em $gw:22 — a política não cobre INPUT" ;;
    BLOQUEADO:TimeoutError|BLOQUEADO:timeout) falhou "$r — timeout não prova recusa" ;;
    *) passou "$r ($gw:22 recusado)" ;;
  esac
fi

# ---------------------------------------------------------- 6h · destino AUTORIZADO alcança
titulo "destino DENTRO da allowlist é alcançável"
n_aut=$(autorizados)
if [[ "$n_aut" -eq 0 ]]; then
  adiados=$((adiados+1))
  printf '     ADIADO  a allowlist não declara nenhum destino. NAO conta como falha.\n'
elif [[ -z "$(ip_de simulador)" ]]; then
  adiados=$((adiados+1))
  printf '     ADIADO  simulado fora do ar (suba a sobreposicao de validacao). NAO conta como falha.\n'
else
  # Pelo gateway da bridge, na porta publicada: é assim que o worker o alcança
  # (ver o cabeçalho de docker-compose.testes.yml — proteção do Docker 29 contra
  # roteamento direto para IP de contêiner).
  gw_sim=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
    --format '{{range .NetworkSettings.Networks}}{{.Gateway}} {{end}}' | awk '{print $1}')
  r=$(tenta "$gw_sim" 18443)
  [[ "$r" == "CONECTOU" ]] && passou "$r ($gw_sim:18443 -> 172.31.242.10:8443, da allowlist)" \
    || falhou "$r — o destino autorizado não foi alcançado"
fi

# ---------------------------------------------------------- 6i · falha fechada
titulo "allowlist VAZIA não autoriza destino nenhum"
vazia=$(mktemp); printf '# sem destinos\n' > "$vazia"
saida=$(sudo NETOPS_ALLOWLIST_FILE="$vazia" "$POLITICA" verify 2>&1 || true)
sudo NETOPS_ALLOWLIST_FILE="$vazia" "$POLITICA" apply >/dev/null 2>&1
r=$(tenta 198.51.100.1 443)
politica apply >/dev/null 2>&1   # restaura a política de operação
rm -f "$vazia"
[[ "$r" != "CONECTOU" ]] && passou "sem lista, nenhum destino — falha fechada" \
  || falhou "allowlist vazia liberou egress"

# ---------------------------------------------------------- 6j · curinga é RECUSADO
titulo "curinga na allowlist RECUSA a aplicação inteira"
curinga=$(mktemp); printf 'destino 0.0.0.0/0 443\n' > "$curinga"
if sudo NETOPS_ALLOWLIST_FILE="$curinga" "$POLITICA" apply >/dev/null 2>&1; then
  falhou "aceitou 0.0.0.0/0 — a allowlist deixaria de ser allowlist"
  politica apply >/dev/null 2>&1
else
  passou "recusou aplicar com curinga"
fi
rm -f "$curinga"
politica apply >/dev/null 2>&1

# ============================ ESCOPO DA REGRA DE INPUT (mudança material)
#
# A política passou a inserir regras na chain INPUT em 2026-08-31. INPUT é a
# chain de TODO tráfego destinado ao host — SSH de operador, agente de
# monitoração, servidor web de outro projeto, resposta de DNS do próprio host.
# Uma regra larga demais ali não derruba um contêiner: derruba a máquina, e
# derruba pelo caminho de administração, que é o que se usaria para consertar.
#
# Estes casos existem para provar que o alcance é UM: pacotes cuja interface de
# entrada é a bridge do worker. Tudo o mais na INPUT é indiferente à política.

# --------------------------------------------- 6k · a regra casa pela INTERFACE
titulo "as regras de INPUT casam SOMENTE pela bridge do worker"
regras_input=$(sudo iptables -S INPUT | grep -- "$TAG:")
fora_do_escopo=$(printf '%s\n' "$regras_input" | grep -v -- "-i $EDGE" || true)
if [[ -z "$fora_do_escopo" ]]; then
  passou "todas as $(printf '%s\n' "$regras_input" | grep -c . ) regras exigem -i $EDGE"
else
  falhou "regra de INPUT sem restrição de interface: $fora_do_escopo"
fi

# --------------------------------------------- 6l · SSH do operador intacto
titulo "SSH ao host, de FORA da bridge, continua funcionando"
# O teste roda POR SSH. Se a política tivesse cortado a administração da
# máquina, esta linha não seria alcançada — mas a verificação é explícita
# mesmo assim, porque "o teste rodou" não é o mesmo que "foi medido".
lan=$(ip -4 -br addr show scope global | awk '{print $3}' | cut -d/ -f1 | head -1)
if [[ -z "$lan" ]]; then
  falhou "não foi possível descobrir o endereço do host"
else
  if timeout 5 bash -c "</dev/tcp/$lan/22" 2>/dev/null; then
    passou "$lan:22 alcançável do próprio host (administração preservada)"
  else
    falhou "$lan:22 inalcançável — a política atingiu o caminho de administração"
  fi
fi

# --------------------------------------------- 6m · outra bridge não é afetada
titulo "contêiner de OUTRA bridge não é atingido pela política"
# `docker0` é a bridge padrão, onde vivem os contêineres de qualquer outro
# projeto na mesma máquina. A política não a nomeia em lugar nenhum, e este caso
# mede em vez de confiar no texto.
alheio=$(docker run -d --rm --network bridge python:3.12-slim \
           python -c "import time; time.sleep(60)" 2>/dev/null || true)
if [[ -z "$alheio" ]]; then
  adiados=$((adiados+1))
  printf '     ADIADO  nao foi possivel subir o container de controle. NAO conta como falha.\n'
else
  gw_alheio=$(docker inspect "$alheio" --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}')
  r=$(docker exec "$alheio" python -c "
import socket, sys
s = socket.socket(); s.settimeout(4)
try: s.connect(('$gw_alheio', 22)); print('CONECTOU')
except Exception as e: print(type(e).__name__)
" 2>&1 | tail -1)
  docker rm -f "$alheio" >/dev/null 2>&1
  # O worker é recusado no mesmo destino (caso 6g2). Um contêiner de outra
  # bridge não: a política é sobre o worker, e não sobre contêineres em geral.
  [[ "$r" == "CONECTOU" ]] \
    && passou "contêiner em docker0 alcança o host normalmente ($r)" \
    || falhou "$r — a política atingiu tráfego que não é do worker"
fi

# --------------------------------------- 6n · o alcance da regra, medido nos dois lados
titulo "o worker está INTEIRAMENTE coberto; o alcance da regra é a bridge, não o contêiner"
#
# A regra casa por INTERFACE DE ENTRADA, não por contêiner. Duas consequências,
# e as duas precisam ser medidas em vez de deduzidas do texto:
#
#   1. O WORKER está inteiramente coberto — ele tem uma única interface, a de
#      borda. Não há segundo caminho para o host.
#   2. A APLICAÇÃO está na mesma bridge e é alcançada por ela ali. Mas `web`
#      também está em `netops-data0`, e por essa interface a regra NÃO vale.
#
# T760/T761 · INPUT também cobre netops-data0: SSH do host pela data deve ser
# recusado; tráfego web→postgres na bridge continua (não é INPUT do host).
redes_worker=$("${COMPOSE[@]}" exec -T worker sh -c 'ls /sys/class/net | grep -c "^eth"' 2>/dev/null | tr -d '\r')
if [[ "$redes_worker" != "1" ]]; then
  falhou "o worker tem $redes_worker interfaces — a cobertura deixou de ser completa"
else
  passou "o worker tem 1 interface, e ela é a bridge coberta pela regra"
fi

titulo "pela bridge de BORDA, a regra vale para a aplicação também"
gw_edge=$(docker inspect "$("${COMPOSE[@]}" ps -q web)" \
  --format '{{range $n, $v := .NetworkSettings.Networks}}{{if (contains $n "edge")}}{{$v.Gateway}}{{end}}{{end}}' 2>/dev/null)
[[ -z "$gw_edge" ]] && gw_edge=$(docker inspect "$("${COMPOSE[@]}" ps -q worker)" \
  --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}')
r=$("${COMPOSE[@]}" exec -T web node -e "
const net = require('node:net');
const s = net.connect(22, process.argv[1]);
s.setTimeout(4000);
s.on('connect', () => { console.log('CONECTOU'); s.destroy(); });
s.on('timeout', () => { console.log('timeout'); s.destroy(); });
s.on('error', (e) => console.log(e.code));
" "$gw_edge" 2>&1 | tail -1)
case "$r" in
  CONECTOU) falhou "a aplicação alcançou o SSH do host pela bridge de borda — a regra não cobriu a bridge" ;;
  timeout)  falhou "$r — timeout não prova recusa" ;;
  *)        passou "$r (a regra alcança a bridge inteira, não só o contêiner do worker)" ;;
esac

titulo "T760 · pela bridge de DADOS, SSH do host é recusado"
gw_data=$(docker inspect "$("${COMPOSE[@]}" ps -q web)" \
  --format '{{range $n, $v := .NetworkSettings.Networks}}{{if (contains $n "data")}}{{$v.Gateway}}{{end}}{{end}}' 2>/dev/null)
if [[ -z "$gw_data" ]]; then
  falhou "gateway data0 não resolvido — topologia Compose inesperada"
else
  r=$("${COMPOSE[@]}" exec -T web node -e "
const net = require('node:net');
const s = net.connect(22, process.argv[1]);
s.setTimeout(4000);
s.on('connect', () => { console.log('CONECTOU'); s.destroy(); });
s.on('timeout', () => { console.log('timeout'); s.destroy(); });
s.on('error', (e) => console.log(e.code));
" "$gw_data" 2>&1 | tail -1)
  case "$r" in
    CONECTOU) falhou "web alcançou SSH do host pela data0 — patch T760 ausente" ;;
    timeout)  falhou "$r — timeout não prova recusa (T763)" ;;
    *)        passou "$r (SSH negado via data0 — T763)" ;;
  esac
fi

titulo "T761 · web ainda alcança PostgreSQL na data (regressão)"
pg_ok=$("${COMPOSE[@]}" exec -T web node -e "
const net = require('node:net');
const s = net.connect(5432, 'postgres');
s.setTimeout(4000);
s.on('connect', () => { console.log('CONECTOU'); s.destroy(); });
s.on('timeout', () => { console.log('timeout'); s.destroy(); });
s.on('error', (e) => console.log(e.code));
" 2>&1 | tail -1)
case "$pg_ok" in
  CONECTOU) passou "web→postgres:5432 ok após patch data0" ;;
  *)        falhou "web não alcança postgres ($pg_ok) — regra data0 larga demais" ;;
esac

# ---------------------------------------------------------- 7 · idempotência apply
titulo "aplicar duas vezes não duplica regra"
antes=$(conta_nossas)
politica apply >/dev/null 2>&1
depois=$(conta_nossas)
# O total deixou de ser fixo em 2026-08-30: a allowlist administrativa (T334)
# acrescenta uma regra por destino e duas por resolvedor de DNS. O que este caso
# prova é a IDEMPOTÊNCIA — reaplicar não duplica —, e comparar com um número
# cravado passaria a reprovar a cada destino novo, que é a forma mais rápida de
# um teste virar ruído.
[[ "$antes" -eq "$depois" && "$depois" -ge 6 ]] \
  && passou "$depois regras antes e depois da reaplicação (sem duplicar)" \
  || falhou "antes=$antes depois=$depois (esperado iguais e >= 6)"

# ---------------------------------------------------------- 8 e 9 · limpeza
titulo "regra de terceiro na $CHAIN é preservada pela limpeza"
sudo iptables -A "$CHAIN" -p tcp --dport 65001 -m comment --comment "projeto-terceiro:nao-tocar" -j ACCEPT
terceiros_antes=$(conta_terceiros)
politica remove >/dev/null 2>&1
terceiros_depois=$(conta_terceiros)
if sudo iptables -S "$CHAIN" | grep -q "projeto-terceiro:nao-tocar"; then
  passou "regra de terceiro intacta (antes=$terceiros_antes depois=$terceiros_depois)"
else
  falhou "regra de terceiro foi REMOVIDA — a limpeza destruiu configuração alheia"
fi

titulo "limpar duas vezes não falha"
politica remove >/dev/null 2>&1
segunda=$?
nossas=$(conta_nossas)
[[ "$segunda" -eq 0 && "$nossas" -eq 0 ]] \
  && passou "segunda limpeza saiu 0, nenhuma regra nossa restante" \
  || falhou "exit=$segunda regras_nossas=$nossas"

# ---------------------------------------------------------- 10 · rollback
titulo "falha parcial reverte tudo o que a execução inseriu"
# Limpa, injeta uma regra INVÁLIDA no meio da política e aplica: as primeiras
# entram, a quarta falha, e o rollback precisa deixar ZERO regras nossas.
# Porta 99999 é inválida para o iptables e falha na inserção, não na sintaxe do
# script — que é exatamente o modo de falha que o rollback existe para cobrir.
politica remove >/dev/null 2>&1
# A injeção é por CONFIGURAÇÃO, não por reescrita do script. `WORKER_PORT` é
# sobreponível de propósito: 99999 está fora da faixa e o `iptables` recusa a
# inserção — falha no meio da aplicação, que é o modo que o rollback existe para
# cobrir. Reescrever o arquivo com `sed`, como este caso fazia até 2026-08-30,
# amarrava o teste ao formato interno das regras: quando o formato mudou, o
# `sed` deixou de casar, nenhuma falha foi injetada, e o caso passou a reprovar
# por um motivo que não era o dele.
sudo NETOPS_ALLOWLIST_FILE="$NETOPS_ALLOWLIST_FILE" WORKER_PORT=99999 "$POLITICA" apply >/dev/null 2>&1
restantes=$(conta_nossas)
[[ "$restantes" -eq 0 ]] \
  && passou "nenhuma regra do projeto permaneceu após falha parcial (rollback completo)" \
  || falhou "$restantes regra(s) órfã(s) após falha — rollback incompleto"

# ---------------------------------------------------------- 11 · reversão total
titulo "após limpeza, as chains voltam ao estado anterior"
sudo iptables -D "$CHAIN" -p tcp --dport 65001 -m comment --comment "projeto-terceiro:nao-tocar" -j ACCEPT 2>/dev/null
politica remove >/dev/null 2>&1
residuais=$(conta_nossas)
[[ "$residuais" -eq 0 ]] \
  && passou "nenhuma regra do projeto na $CHAIN nem no INPUT" \
  || falhou "$residuais regra(s) residual(is)"

# ---------------------------------------------------------- 12 · chains do Docker
titulo "chains gerenciadas pelo Docker permanecem inalteradas"
intactas=1
for c in DOCKER DOCKER-FORWARD DOCKER-BRIDGE DOCKER-CT DOCKER-ISOLATION-STAGE-1 FORWARD OUTPUT; do
  if sudo iptables -S "$c" 2>/dev/null | grep -q -- "$TAG:"; then
    falhou "chain $c contém regra nossa — não deveria"; intactas=0
  fi
done
# A política vive em exatamente DUAS chains, e a lista acima cobre o resto: uma
# regra nossa aparecendo em qualquer outra é escopo crescendo sem decisão.
[[ $intactas -eq 1 ]] && passou "nenhuma regra do projeto fora de $CHAIN e INPUT"

# ---------------------------------------------------------- reaplicar e concluir
politica apply >/dev/null 2>&1

# ================================================== T452/T453 · dispositivos (opcional)
#
# Só roda quando NETOPS_DEVICES_ALLOWLIST aponta para a extensão documentada.
# Não altera a política persistente do host — usa allowlist temporária como
# validar-dispositivo-2.sh. Sem a variável, estes casos são omitidos.

if [[ -n "${NETOPS_DEVICES_ALLOWLIST:-}" ]]; then
  ALLOWLIST_DEV="${NETOPS_DEVICES_ALLOWLIST}"
  COMPOSE_DEV=(docker compose -f ../../compose/docker-compose.yml)
  [[ -f ../../compose/docker-compose.testes.yml ]] \
    && COMPOSE_DEV+=(-f ../../compose/docker-compose.testes.yml)
  [[ -f ../../compose/docker-compose.devices-testes.yml ]] \
    && COMPOSE_DEV+=(-f ../../compose/docker-compose.devices-testes.yml)

  titulo "modo dispositivos: allowlist temporária em $ALLOWLIST_DEV"
  if [[ ! -f "$ALLOWLIST_DEV" ]]; then
    falhou "NETOPS_DEVICES_ALLOWLIST aponta para arquivo inexistente"
  else
    politica_dev() { sudo NETOPS_ALLOWLIST_FILE="$ALLOWLIST_DEV" "$POLITICA" "$@"; }
    politica_dev apply >/dev/null 2>&1

    titulo "dispositivo: destino SSH autorizado (22001) alcançável"
    gw_dev=$(docker inspect "$("${COMPOSE_DEV[@]}" ps -q worker 2>/dev/null | head -1)" \
      --format '{{range .NetworkSettings.Networks}}{{.Gateway}} {{end}}' 2>/dev/null | awk '{print $1}')
    if [[ -z "$gw_dev" ]] || [[ -z "$("${COMPOSE_DEV[@]}" ps -q sim-dispositivos 2>/dev/null | head -1)" ]]; then
      adiados=$((adiados+1))
      printf '     ADIADO  sim-dispositivos fora do ar (suba devices-testes.yml). NAO conta como falha.\n'
    else
      r=$(tenta "$gw_dev" 22001)
      [[ "$r" == "CONECTOU" ]] && passou "$r ($gw_dev:22001 -> sim SSH)" \
        || falhou "$r — egress SSH de dispositivo bloqueado com allowlist de teste"
    fi

    titulo "dispositivo: porta SSH NÃO autorizada (22998) recusada"
    if [[ -n "$gw_dev" ]]; then
      r=$(tenta "$gw_dev" 22998)
      case "$r" in
        CONECTOU) falhou "alcançou porta SSH fora da allowlist de dispositivos" ;;
        *) passou "$r (porta não declarada recusada)" ;;
      esac
    else
      adiados=$((adiados+1))
      printf '     ADIADO  sem gateway do worker. NAO conta como falha.\n'
    fi

    politica apply >/dev/null 2>&1
  fi
fi

printf '\n== Resultado ==\n'
if [[ $falhas -eq 0 ]]; then
  printf '  Isolamento provado por nome E por IP, com convivência preservada. (%d casos, %d adiado(s))\n' "$caso" "$adiados"
  # O único adiamento possível hoje é o simulado de conector fora do ar. O
  # antigo "depende de T136" saiu em 2026-08-31: T136 foi entregue no 1A.2, e
  # um adiamento cuja dependência já caiu é pior que teste ausente — parece
  # coberto.
  [[ $adiados -gt 0 ]] && printf '  ADIADO: o simulado de conector nao esta de pe (suba docker-compose.testes.yml).\n'
  exit 0
else
  printf '  %d de %d verificação(ões) falharam. A instalação NÃO está isolada.\n' "$falhas" "$caso"
  exit 1
fi
