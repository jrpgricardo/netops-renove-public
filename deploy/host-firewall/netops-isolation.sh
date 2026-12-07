#!/usr/bin/env bash
# Política de isolamento do worker NetOps, ancorada na chain DOCKER-USER (T187).
#
# POR QUE DOCKER-USER: o daemon do Docker cria `FORWARD` com
# `hook forward priority filter` — a MESMA prioridade que uma chain nftables
# própria usaria. Duas chains no mesmo hook e prioridade têm ordem de avaliação
# INDEFINIDA, e "às vezes bloqueia" é o pior desfecho para uma garantia de
# isolamento. DOCKER-USER é consultada ANTES das chains de encaminhamento do
# Docker e é mantida vazia exatamente para receber regras do operador.
#
# POR QUE iptables E NÃO nft: a tabela `ip filter` é marcada pelo kernel como
# "managed by iptables-nft, do not touch!". A interface suportada para essa
# chain é o iptables, que nas distribuições homologadas já é o wrapper
# nf_tables — o BACKEND continua sendo nftables, muda apenas a porta de entrada,
# e é a porta que o Docker reconhece (ADR-0010).
#
# CONVIVÊNCIA: cada regra carrega -m comment --comment "netops-isolation:<nome>".
# É o que permite aplicar sem duplicar, limpar sem falhar, e remover APENAS o
# que este projeto criou. Regra de outro projeto na mesma chain é preservada:
# esvaziar DOCKER-USER seria destruir configuração alheia por conveniência.
#
# NUNCA executa flush (nem `nft flush ruleset`, nem `iptables -F`) e não altera
# nenhuma chain gerenciada pelo Docker além de inserir e remover regras
# identificáveis na DOCKER-USER.
#
# Uso:  sudo ./netops-isolation.sh apply|remove|verify|list
set -uo pipefail

TAG="netops-isolation"
CHAIN="DOCKER-USER"
# T334 · A política deixou de viver só na DOCKER-USER.
#
# `DOCKER-USER` é consultada no FORWARD, e FORWARD só vê o que o host ROTEIA.
# Tráfego de contêiner para um endereço DO PRÓPRIO HOST não é roteado: é INPUT.
# Isso significa que, de 2026-08-27 até 2026-08-30, a regra `sem-egress`
# prometia "nenhuma saída" e o worker alcançava **qualquer serviço escutando no
# host** — inclusive o SSH, medido em 172.31.241.1:22 e 10.0.2.10:22.
#
# A promessa e o mecanismo não batiam, e o texto da política era a parte errada.
CHAIN_HOST="INPUT"
EDGE="netops-edge0"        # bridge do worker            (docker-compose.yml)
DATA="netops-data0"        # bridge da aplicação/PG/Bao  (docker-compose.yml) · B-019/T760
DATA_NET="10.240.0.0/24" # PostgreSQL e OpenBao        (docker-compose.yml)
EDGE_NET="172.31.241.0/24" # aplicação e worker          (docker-compose.yml)
APP_PORT=3443              # fronteira worker -> aplicação
# Sobreponível para que o teste de rollback injete uma porta inválida e prove
# que a aplicação parcial se desfaz. Em operação, ninguém a define.
WORKER_PORT="${WORKER_PORT:-8443}"   # fronteira aplicação -> worker (1B, ADR-0016)
REDIS_PORT="${REDIS_PORT:-6379}"     # jti/lock (Incremento 2, ADR-0006)

# Allowlist administrativa de egress (T334, B-018). Estática, do host, e lida
# uma vez na aplicação da política. `NETOPS_ALLOWLIST_FILE` existe para o teste
# apontar para a própria amostra sem tocar no arquivo de operação.
ALLOWLIST="${NETOPS_ALLOWLIST_FILE:-$(dirname "$0")/connector-allowlist.conf}"

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
ok()  { printf '  OK  %s\n' "$*"; }

# Ordem de inserção = ordem de avaliação. `established` primeiro (cortar conexão
# em curso não isola nada, só quebra o que já foi autorizado); a NEGAÇÃO antes de
# qualquer permissão, porque bloqueio depois de um accept genérico é decoração.
#
# `nega-intra` (6) fecha o buraco medido em 2026-08-27: tráfego DENTRO da mesma
# bridge é comutado em camada 2 e, sem `br_netfilter`, não passa pelo netfilter —
# o worker alcançava QUALQUER porta do web, não só a 3443, e a regra `permite-web`
# era inócua. Com o módulo carregado, o tráfego passa por esta chain e tudo o que
# não for a porta da fronteira é recusado.
#
# ---------------------------------------------------------------- allowlist
#
# Lê o arquivo administrativo e emite as regras dele. Falha FECHADA: arquivo
# ausente, vazio ou só com comentários produz zero permissões, e o worker não
# alcança destino nenhum. "Sem lista, tudo liberado" transformaria esquecer de
# configurar em permitir tudo — o pior padrão possível numa fronteira de saída.
#
# Curinga é RECUSADO, não ignorado: `0.0.0.0/0` numa allowlist é a allowlist
# dizendo que não é uma. Recusar a aplicação inteira é melhor que aplicar uma
# política que finge restringir.
ler_allowlist() {
  local tipo a b n=0
  [[ -f "$ALLOWLIST" ]] || return 0
  while read -r tipo a b _; do
    [[ -z "${tipo:-}" || "${tipo:0:1}" == "#" ]] && continue
    case "$tipo" in
      dns)
        [[ -n "${a:-}" ]] || die "allowlist: 'dns' sem endereço"
        [[ "$a" == "0.0.0.0/0" || "$a" == "any" ]] && die "allowlist: curinga em 'dns' ($a)"
        n=$((n+1))
        printf 'dns|%s|%s\n' "$a" "$n"
        ;;
      destino)
        [[ -n "${a:-}" && -n "${b:-}" ]] || die "allowlist: 'destino' precisa de <cidr> <porta>"
        [[ "$a" == "0.0.0.0/0" || "$a" == "::/0" ]] && die "allowlist: curinga em 'destino' ($a)"
        [[ "$b" =~ ^[0-9]+$ ]] || [[ "$b" =~ ^[0-9]+:[0-9]+$ ]] \
          || die "allowlist: porta inválida em 'destino' ($b)"
        n=$((n+1))
        printf 'destino|%s %s|%s\n' "$a" "$b" "$n"
        ;;
      *) die "allowlist: diretiva desconhecida '$tipo' (use 'dns' ou 'destino')" ;;
    esac
  done < "$ALLOWLIST"
}

# Formato: <chain>|<índice>|<spec sem comentário>|<nome>
#
# A ORDEM É A POLÍTICA. Índice = ordem de avaliação DENTRO da chain.
# `established` primeiro (cortar conexão em curso não isola nada); as NEGAÇÕES
# antes das permissões largas; e cada permissão estreita imediatamente antes da
# negação que ela excepciona — `permite-worker` antes de `nega-intra`,
# `permite-conector-N` antes de `sem-egress`. Uma permissão depois da sua
# negação é decoração.
regras() {
  local i=1 j=1
  emitir()      { printf '%s|%d|%s|%s\n' "$CHAIN" "$i" "$1" "$2"; i=$((i+1)); }
  emitir_host() { printf '%s|%d|%s|%s\n' "$CHAIN_HOST" "$j" "$1" "$2"; j=$((j+1)); }

  emitir "-i $EDGE -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT" established
  # O RETORNO, que a política não tinha até 2026-08-30 (T334).
  #
  # As demais regras casam por `-i $EDGE`: elas governam o que SAI da bridge do
  # worker. A resposta vem pela interface do outro lado, não casa com nenhuma
  # delas, e cai no `DOCKER-ISOLATION-STAGE-1` do Docker, que descarta tráfego
  # entre bridges. O sintoma é `tempo_limite` em toda verificação — a saída
  # autorizada, a volta silenciosamente perdida, e o operador procurando latência
  # num conector que respondeu na hora.
  #
  # `ESTABLISHED,RELATED` não abre caminho novo: só deixa voltar o que uma
  # conexão já autorizada pediu. Um SYN de fora continua sem entrar.
  emitir "-o $EDGE -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT" established-retorno
  emitir "-i $EDGE -d $DATA_NET -j REJECT --reject-with icmp-admin-prohibited" nega-dados

  # DNS ESTRITAMENTE NECESSÁRIO (T334). Até 2026-08-30 as regras liberavam a
  # porta 53 para QUALQUER destino — um canal de saída para qualquer host que
  # atendesse em 53, que é o túnel mais antigo que existe. Agora só os
  # resolvedores nomeados na allowlist, e nenhum se ela não nomear nenhum.
  #
  # O nome dos serviços do Compose NÃO depende disto: o resolvedor embutido do
  # Docker responde em 127.0.0.11, dentro do namespace, e nunca atravessa a
  # DOCKER-USER.
  local tipo valor idx
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "dns" ]] || continue
    emitir "-i $EDGE -d $valor -p udp --dport 53 -j ACCEPT" "dns-udp-$idx"
    emitir "-i $EDGE -d $valor -p tcp --dport 53 -j ACCEPT" "dns-tcp-$idx"
  done < <(ler_allowlist)

  # Fronteira worker -> aplicação (1A.2).
  emitir "-i $EDGE -o $EDGE -d $EDGE_NET -p tcp --dport $APP_PORT -j ACCEPT" permite-web
  # Fronteira aplicação -> worker (1B): é por ela que o valor da credencial
  # viaja, sob mTLS. Precisa vir ANTES de `nega-intra`, que rejeita todo o
  # resto dentro da bridge.
  emitir "-i $EDGE -o $EDGE -d $EDGE_NET -p tcp --dport $WORKER_PORT -j ACCEPT" permite-worker
  # Redis compartilhado na edge (ADR-0006): jti e lock. Sem isto, `nega-intra`
  # rejeita 6379 e a validação falha fechada com job_store_unavailable.
  emitir "-i $EDGE -o $EDGE -d $EDGE_NET -p tcp --dport $REDIS_PORT -j ACCEPT" permite-redis
  emitir "-i $EDGE -o $EDGE -j REJECT --reject-with icmp-port-unreachable" nega-intra

  # Egress de conector: só o que a allowlist administrativa nomeia.
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "destino" ]] || continue
    set -- $valor
    emitir "-i $EDGE ! -o $EDGE -d $1 -p tcp --dport $2 -j ACCEPT" "permite-conector-$idx"
  done < <(ler_allowlist)

  emitir "-i $EDGE ! -o $EDGE -j REJECT --reject-with icmp-admin-prohibited" sem-egress

  # ------------------------------------------------------------- INPUT
  #
  # O host é um destino como outro qualquer, e até T334 era o único que a
  # política não enxergava. As mesmas três decisões valem aqui: deixar voltar o
  # que já foi autorizado, permitir só o que a allowlist nomeia, e recusar o
  # resto.
  emitir_host "-i $EDGE -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT" host-established
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "dns" ]] || continue
    emitir_host "-i $EDGE -d $valor -p udp --dport 53 -j ACCEPT" "host-dns-udp-$idx"
    emitir_host "-i $EDGE -d $valor -p tcp --dport 53 -j ACCEPT" "host-dns-tcp-$idx"
  done < <(ler_allowlist)
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "destino" ]] || continue
    set -- $valor
    emitir_host "-i $EDGE -d $1 -p tcp --dport $2 -j ACCEPT" "host-permite-$idx"
  done < <(ler_allowlist)
  emitir_host "-i $EDGE -j REJECT --reject-with icmp-admin-prohibited" host-sem-acesso

  # ------------------------------------------------------------- INPUT data0 (B-019 / T760)
  #
  # A aplicação também está em netops-data0. Sem regra equivalente, web alcança
  # SSH do host via gateway 10.240.0.1. Contêiner→contêiner na mesma bridge
  # (PG/OpenBao) NÃO passa por INPUT do host — só tráfego cujo destino é o
  # próprio host. Portanto: established + reject o resto é seguro para a plataforma.
  emitir_host "-i $DATA -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT" host-data-established
  emitir_host "-i $DATA -j REJECT --reject-with icmp-admin-prohibited" host-data-sem-acesso
}

# Valida a allowlist ANTES de qualquer uso.
#
# `ler_allowlist` é consumida por `< <(...)`, e um `die` lá dentro mata apenas o
# subshell: a aplicação seguiria em frente com a diretiva inválida simplesmente
# ausente. Foi o que aconteceu com `0.0.0.0/0` — a política aplicava sem o
# curinga e sem avisar, o que é pior que aplicar com ele, porque parece certo.
validar_allowlist() {
  [[ -f "$ALLOWLIST" ]] || return 0
  local tipo a b n=0
  while read -r tipo a b _; do
    n=$((n+1))
    [[ -z "${tipo:-}" || "${tipo:0:1}" == "#" ]] && continue
    case "$tipo" in
      dns)
        [[ -n "${a:-}" ]] || die "allowlist linha $n: 'dns' sem endereço"
        [[ "$a" == "0.0.0.0/0" || "$a" == "any" ]] && die "allowlist linha $n: curinga em 'dns' ($a)"
        ;;
      destino)
        [[ -n "${a:-}" && -n "${b:-}" ]] || die "allowlist linha $n: 'destino' precisa de <cidr> <porta>"
        [[ "$a" == "0.0.0.0/0" || "$a" == "::/0" ]] && die "allowlist linha $n: curinga em 'destino' ($a)"
        [[ "$b" =~ ^[0-9]+$ ]] || [[ "$b" =~ ^[0-9]+:[0-9]+$ ]] \
          || die "allowlist: porta inválida em 'destino' ($b)"
        if [[ "$b" =~ ^[0-9]+$ ]]; then
          [[ "$b" -ge 1 && "$b" -le 65535 ]] || die "allowlist linha $n: porta fora da faixa ($b)"
        else
          local pmin=${b%%:*} pmax=${b##*:}
          [[ "$pmin" =~ ^[0-9]+$ && "$pmax" =~ ^[0-9]+$ ]] \
            || die "allowlist linha $n: faixa de porta inválida ($b)"
          [[ "$pmin" -ge 1 && "$pmax" -le 65535 && "$pmin" -le "$pmax" ]] \
            || die "allowlist linha $n: faixa de porta fora da faixa ($b)"
        fi
        ;;
      *) die "allowlist linha $n: diretiva desconhecida '$tipo' (use 'dns' ou 'destino')" ;;
    esac
  done < "$ALLOWLIST"
  return 0
}

precondicoes() {
  [[ "$(id -u)" -eq 0 ]] || die "rode como root: as regras vivem no host"
  command -v iptables >/dev/null || die "iptables ausente"
  iptables -S "$CHAIN" >/dev/null 2>&1 \
    || die "chain $CHAIN inexistente — o Docker precisa estar instalado e ativo"

  # Sem br_netfilter, tráfego dentro da mesma bridge NÃO chega ao netfilter, e
  # as regras 5 e 6 (fronteira worker->web) não valem nada. Falha fechada: uma
  # política que silenciosamente não filtra é pior que política nenhuma, porque
  # quem lê a chain conclui que está protegido.
  [[ -f /proc/sys/net/bridge/bridge-nf-call-iptables ]] \
    || die "módulo br_netfilter não carregado — rode bootstrap-host.sh (etapa 6)"
  [[ "$(cat /proc/sys/net/bridge/bridge-nf-call-iptables)" == "1" ]] \
    || die "net.bridge.bridge-nf-call-iptables=0 — tráfego intra-bridge não seria filtrado"

  validar_allowlist
}

# Remove TODAS as ocorrências de uma regra nossa, pelo nome, por número de linha
# (do maior para o menor, para os índices não se deslocarem no meio do laço).
remover_por_nome() {
  local nome="$1" chain="${2:-$CHAIN}" nums n removidas=0
  nums=$(iptables -L "$chain" --line-numbers -n 2>/dev/null \
         | awk -v t="$TAG:$nome" '$0 ~ t {print $1}' | sort -rn)
  for n in $nums; do
    iptables -D "$chain" "$n" 2>/dev/null && removidas=$((removidas+1))
  done
  echo "$removidas"
}

aplicar() {
  precondicoes
  local inseridas=() chain idx spec nome full linha
  while IFS='|' read -r chain idx spec nome; do
    [[ -z "${nome:-}" ]] && continue
    full="$spec -m comment --comment $TAG:$nome"
    # Idempotência: -C pergunta ao kernel se a regra já existe, exatamente como
    # seria inserida. Aplicar duas vezes não duplica.
    if iptables -C "$chain" $full 2>/dev/null; then
      ok "$nome já presente (idempotente)"
      continue
    fi
    if iptables -I "$chain" "$idx" $full 2>/dev/null; then
      inseridas+=("$chain:$nome")
      ok "$nome inserida na $chain, posição $idx"
    else
      printf '  FALHA ao inserir %s — REVERTENDO esta execução\n' "$nome" >&2
      # Rollback: desfaz SÓ o que esta execução inseriu. Regras de execuções
      # anteriores e de terceiros permanecem — reverter mais que o próprio
      # estrago seria trocar um problema por outro maior.
      local r
      for r in "${inseridas[@]}"; do
        remover_por_nome "${r#*:}" "${r%%:*}" >/dev/null
        printf '  revertida: %s\n' "$r" >&2
      done
      die "aplicação parcial revertida; nenhuma regra deste projeto permaneceu"
    fi
  done < <(regras)
  validar
}

remover() {
  precondicoes
  local total=0 chain nome n
  while IFS='|' read -r chain _ _ nome; do
    [[ -z "${nome:-}" ]] && continue
    n=$(remover_por_nome "$nome" "$chain")
    total=$((total + n))
  done < <(regras)
  # Limpar duas vezes não falha: na segunda, total=0 e a saída continua 0.
  ok "removidas $total regra(s) de $TAG; demais regras da $CHAIN preservadas"
  local restantes
  restantes=$(iptables -S "$CHAIN" | grep -c -- "-A $CHAIN" || true)
  ok "regras de terceiros ainda na $CHAIN: $restantes"
  return 0
}

validar() {
  precondicoes
  local faltando=0 chain nome
  while IFS='|' read -r chain _ _ nome; do
    [[ -z "${nome:-}" ]] && continue
    if iptables -S "$chain" | grep -q -- "$TAG:$nome"; then
      ok "regra presente: $nome"
    else
      printf '  AUSENTE  %s\n' "$nome" >&2
      faltando=1
    fi
  done < <(regras)
  [[ $faltando -eq 0 ]] || die "política incompleta — não considere o host isolado"

  # A ORDEM é metade da política. Uma regra presente na posição errada passa
  # por esta função se ela só conferir presença — e foi por isso que a
  # verificação de ordem existe desde o 1A.2.
  linha_de() {
    iptables -L "${2:-$CHAIN}" --line-numbers -n | awk -v t="$TAG:$1" '$0 ~ t {print $1; exit}'
  }
  antes() {
    local a b; a=$(linha_de "$1" "${3:-$CHAIN}"); b=$(linha_de "$2" "${3:-$CHAIN}")
    [[ -n "$a" && -n "$b" && "$a" -lt "$b" ]] || die "ordem errada: $1 precisa vir antes de $2"
    ok "ordem correta ($1 na $a, antes de $2 na $b)"
  }
  antes nega-dados permite-web
  # As duas permissões estreitas da fronteira interna precisam preceder a
  # negação larga que elas excepcionam.
  antes permite-web nega-intra
  antes permite-worker nega-intra
  antes permite-redis nega-intra

  # E cada destino da allowlist precisa preceder `sem-egress`, senão ele é
  # permitido no papel e negado no fio.
  local tipo valor idx
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "destino" ]] || continue
    antes "permite-conector-$idx" sem-egress
  done < <(ler_allowlist)

  # Quantos destinos a política de fato autoriza. O número aparece porque uma
  # allowlist que cresceu sem ninguém notar é o modo como uma fronteira de saída
  # deixa de ser fronteira.
  # No INPUT vale a mesma regra: a permissão precede a recusa.
  antes host-established host-sem-acesso "$CHAIN_HOST"
  while IFS='|' read -r tipo valor idx; do
    [[ "$tipo" == "destino" ]] || continue
    antes "host-permite-$idx" host-sem-acesso "$CHAIN_HOST"
  done < <(ler_allowlist)

  local n
  n=$(ler_allowlist | grep -c '^destino|' || true)
  ok "destinos de conector autorizados: $n (arquivo: $ALLOWLIST)"
  [[ "$n" -eq 0 ]] && ok "NENHUM destino autorizado — o worker não alcança conector algum"
  return 0
}

case "${1:-apply}" in
  apply)  aplicar ;;
  remove) remover ;;
  verify) validar ;;
  list)   iptables -L "$CHAIN" --line-numbers -n; echo; iptables -L "$CHAIN_HOST" --line-numbers -n ;;
  *)      die "uso: $0 [apply|remove|verify|list]" ;;
esac
