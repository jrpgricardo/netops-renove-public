#!/usr/bin/env bash
# Hardening do host Linux de validação (T191). Idempotente: rodar de novo não quebra.
#
# Distribuições suportadas: Ubuntu Server 22.04+ e Debian 12, detectadas por
# /etc/os-release. O repositório do Docker difere entre as duas, e presumir uma
# delas foi um defeito real: a primeira versão deste script assumia Debian e não
# rodava na VM homologada, que é Ubuntu.
#
# NÃO restringe SSH por IP. Essa decisão é sua, tomada DEPOIS de confirmar que
# sabe entrar sem SSH — pelo console do hipervisor ou acesso físico. Restringir
# por IP é a forma mais comum de se trancar do lado de fora.
# Ver ENVIRONMENT.md, "Acesso de recuperação".
#
# NUNCA executa `nft flush ruleset`. O firewall do host e a política do projeto
# vivem em tabelas SEPARADAS (inet netops_host e inet netops_isolation), e nada
# aqui derruba o ruleset inteiro de uma máquina que é de alguém.
#
# Uso:  sudo ./bootstrap-host.sh "ssh-ed25519 AAAA... voce@maquina"
#       CONFIRMO_UFW=sim sudo -E ./bootstrap-host.sh "..."   (ver etapa 4)
set -euo pipefail

CHAVE="${1:-}"
USUARIO="netops"

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
ok()  { printf '  OK  %s\n' "$*"; }
etapa() { printf '\n== %s ==\n' "$*"; }

[[ "$(id -u)" -eq 0 ]] || die "rode como root (sudo)"
[[ "$(uname -s)" == "Linux" ]] || die "este script é para o host Linux de validação"
[[ -n "$CHAVE" ]] || die "informe sua chave pública SSH como argumento"
grep -qE '^(ssh-ed25519|ssh-rsa|ecdsa-)' <<<"$CHAVE" || die "isso não parece uma chave pública SSH"

# ---------------------------------------------------- distribuição
[[ -r /etc/os-release ]] || die "/etc/os-release ausente — distribuição não identificável"
# shellcheck disable=SC1091
. /etc/os-release
DISTRO_ID="${ID:-}"
CODENAME="${VERSION_CODENAME:-${UBUNTU_CODENAME:-}}"
case "$DISTRO_ID" in
  ubuntu)
    DOCKER_REPO="https://download.docker.com/linux/ubuntu"
    MAJOR="${VERSION_ID%%.*}"
    [[ "${MAJOR:-0}" -ge 22 ]] || die "Ubuntu $VERSION_ID não suportado — exigido 22.04 ou superior"
    ;;
  debian)
    DOCKER_REPO="https://download.docker.com/linux/debian"
    MAJOR="${VERSION_ID%%.*}"
    [[ "${MAJOR:-0}" -ge 12 ]] || die "Debian $VERSION_ID não suportado — exigido 12 ou superior"
    ;;
  *)
    die "distribuição '$DISTRO_ID' não homologada — use Ubuntu Server 22.04+ ou Debian 12"
    ;;
esac
[[ -n "$CODENAME" ]] || die "codename não identificável em /etc/os-release"
printf 'Distribuição: %s %s (%s) — repositório Docker: %s\n' "$PRETTY_NAME" "$VERSION_ID" "$CODENAME" "$DOCKER_REPO"

etapa "1. Usuário de validação"
if id "$USUARIO" >/dev/null 2>&1; then
  ok "usuário $USUARIO já existe"
else
  adduser --disabled-password --gecos "" "$USUARIO"
  ok "usuário $USUARIO criado"
fi
usermod -aG sudo "$USUARIO"
install -d -m 700 -o "$USUARIO" -g "$USUARIO" "/home/$USUARIO/.ssh"
touch "/home/$USUARIO/.ssh/authorized_keys"
grep -qxF "$CHAVE" "/home/$USUARIO/.ssh/authorized_keys" || echo "$CHAVE" >> "/home/$USUARIO/.ssh/authorized_keys"
chmod 600 "/home/$USUARIO/.ssh/authorized_keys"
chown "$USUARIO:$USUARIO" "/home/$USUARIO/.ssh/authorized_keys"
# sudo sem TTY: apply.sh e validate-environment.sh precisam elevar sem prompt.
echo "$USUARIO ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-netops
chmod 440 /etc/sudoers.d/90-netops
visudo -c >/dev/null || die "sudoers inválido — NÃO saia desta sessão até corrigir"
ok "chave instalada e sudo sem TTY configurado"

etapa "2. SSH: só chave, sem root, sem senha"
# Só depois de a chave estar instalada. Na ordem inversa, o próximo login falha.
[[ -s "/home/$USUARIO/.ssh/authorized_keys" ]] || die "authorized_keys vazio — abortando antes de travar o acesso"
cat > /etc/ssh/sshd_config.d/90-netops.conf <<'CONF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
CONF
sshd -t || die "configuração de sshd inválida — nada foi recarregado"
systemctl reload ssh 2>/dev/null || systemctl reload sshd
ok "root e senha bloqueados; autenticação só por chave"

etapa "3. Atualizações automáticas e fail2ban"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq unattended-upgrades fail2ban nftables ca-certificates curl gnupg >/dev/null
systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
systemctl enable --now fail2ban >/dev/null 2>&1 || true
ok "unattended-upgrades e fail2ban ativos"

etapa "4. Firewall de borda (tabela separada da política do projeto)"
# Tabela PRÓPRIA: inet netops_host. A política de isolamento vive em
# inet netops_isolation. Separadas para que derrubar uma nunca derrube a outra
# — em particular, para que a limpeza do teste jamais derrube o SSH.

# UFW pode já estar gerenciando o firewall desta máquina. Ubuntu Server o traz
# por padrão, e num host que é de alguém ele provavelmente está em uso. Carregar
# nossa tabela por cima sem que alguém tenha olhado produziria duas políticas
# no mesmo hook, somando-se de formas que ninguém previu.
if command -v ufw >/dev/null && ufw status 2>/dev/null | head -1 | grep -qi 'active'; then
  if [[ "${CONFIRMO_UFW:-}" != "sim" ]]; then
    cat >&2 <<'AVISO'

  PARADO: o UFW está ATIVO neste host.

  Nada foi alterado. O firewall desta máquina é administrado por quem a mantém,
  e sobrepor uma tabela nossa sem decisão explícita é mudar a política de
  segurança de um host alheio por efeito colateral.

  Antes de decidir, olhe o que existe hoje — SÓ LEITURA:

      sudo ufw status verbose
      sudo nft list ruleset
      sudo iptables -S
      sudo iptables -t nat -S
      sudo docker info

  Caminhos possíveis:

   (a) MANTER o UFW e NÃO carregar a tabela netops_host.
       O UFW já cobre o papel de firewall de borda. A política de isolamento
       do projeto (inet netops_isolation, aplicada por apply.sh) é independente
       e continua valendo — é ela que importa para T187/T188.
       Recomendado quando a VM tem outros usos.

   (b) Prosseguir e carregar netops_host AO LADO do UFW, ciente de que dois
       conjuntos de regras passam a coexistir no hook input:
           CONFIRMO_UFW=sim sudo -E ./bootstrap-host.sh "<sua chave>"

  Em nenhum dos casos este script desativa o UFW ou executa `nft flush ruleset`.

AVISO
    die "confirmação explícita necessária — releia o aviso acima"
  fi
  printf '  AVISO  UFW ativo, prosseguindo por CONFIRMO_UFW=sim: duas políticas coexistirão\n'
fi
cat > /etc/nftables.d-netops-host.nft <<'CONF'
table inet netops_host {
  chain input {
    type filter hook input priority filter; policy drop;
    ct state established,related accept
    ct state invalid drop
    iif "lo" accept
    ip protocol icmp accept
    ip6 nexthdr icmpv6 accept
    tcp dport 22 accept comment "SSH — restrinja por IP no firewall do provedor"
  }
  chain output { type filter hook output priority filter; policy accept; }
}
CONF
nft -c -f /etc/nftables.d-netops-host.nft || die "firewall de borda inválido — nada foi carregado"
nft -f /etc/nftables.d-netops-host.nft
grep -q 'netops-host' /etc/nftables.conf 2>/dev/null || \
  printf '\ninclude "/etc/nftables.d-netops-host.nft"  # netops-host\n' >> /etc/nftables.conf
systemctl enable nftables >/dev/null 2>&1 || true
ok "firewall de borda carregado e persistente (só 22 exposta)"

etapa "5. br_netfilter — filtragem do tráfego intra-bridge"
# Sem este módulo, tráfego DENTRO de uma bridge Docker é comutado em camada 2 e
# não chega ao netfilter. Medido em 2026-08-27: o worker alcançava QUALQUER porta
# do web, e a regra que promete "apenas 3443" não era consultada.
#
# EFEITO COLATERAL, e ele é do host inteiro: com bridge-nf-call-iptables=1, TODO
# tráfego de TODAS as bridges passa a atravessar as chains do iptables — inclusive
# o de outros projetos nesta máquina. Em um host de validação isso é aceitável e
# é o que torna a fronteira verificável; num host compartilhado, é mudança de
# comportamento que precisa ser conhecida por quem o administra.
cat > /etc/modules-load.d/netops-br_netfilter.conf <<'CONF'
# Necessário para que a política de isolamento do worker (T187) filtre também o
# tráfego dentro da bridge netops-edge0. Ver deploy/host-firewall/README.md.
br_netfilter
CONF
modprobe br_netfilter 2>/dev/null || true
cat > /etc/sysctl.d/99-netops-bridge.conf <<'CONF'
# T187 / ADR-0010: tráfego intra-bridge precisa atravessar o netfilter, senão a
# fronteira worker -> web:3443 não é filtrada e a política vira decoração.
net.bridge.bridge-nf-call-iptables = 1
net.bridge.bridge-nf-call-ip6tables = 1
CONF
sysctl --system >/dev/null 2>&1 || true
if [[ "$(cat /proc/sys/net/bridge/bridge-nf-call-iptables 2>/dev/null || echo 0)" == "1" ]]; then
  ok "br_netfilter carregado e bridge-nf-call-iptables=1 (persistente)"
else
  die "não foi possível habilitar bridge-nf-call-iptables — a política de T187 não filtraria intra-bridge"
fi

etapa "6. Docker Engine oficial"
if command -v docker >/dev/null && docker --version | grep -qi 'docker version'; then
  ok "Docker já instalado: $(docker --version)"
else
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "$DOCKER_REPO/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # Repositório conforme a distribuição detectada. Se o codename ainda não
  # existir no repositório do Docker (distro recém-lançada), o apt-get abaixo
  # falha com 404 — e falhar é o certo: instalar de outro codename entregaria
  # binários que ninguém testou nesta base.
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] $DOCKER_REPO $CODENAME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  ok "Docker Engine oficial instalado"
fi
usermod -aG docker "$USUARIO"
systemctl enable --now docker >/dev/null 2>&1 || true
ok "usuário $USUARIO no grupo docker"

etapa "Concluído"
cat <<FIM

  Host preparado. ANTES de restringir o SSH a um IP:
    1. confirme que você entra nesta VM sem SSH (console do hipervisor)
    2. abra uma SEGUNDA sessão SSH e mantenha-a viva enquanto testa a restrição

  O usuário $USUARIO precisa reabrir a sessão para o grupo docker valer.

  Próximo passo:  ./validate-environment.sh
FIM
