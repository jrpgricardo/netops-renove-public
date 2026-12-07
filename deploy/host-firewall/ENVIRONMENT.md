# Ambiente Linux homologado — provisionamento e hardening

**T191 · ADR-0010** — "O ambiente de validação faz parte da garantia".

> ## Este host é SOMENTE de validação
>
> Ele existe para provar uma coisa: que o worker **não alcança** PostgreSQL nem OpenBao, nem por nome
> nem por endereço IP. Nada mais.
>
> **Não é ambiente de homologação de produto, não é staging, não recebe dado de cliente e não é
> promovido a nada.** O OpenBao roda em **modo dev**, com token em variável de ambiente — aceitável
> aqui porque nenhuma porta de aplicação é exposta, e motivo suficiente para este host nunca virar
> outra coisa. Se um dia alguém precisar de um staging, provisione outro: reaproveitar este seria
> herdar um cofre em modo dev sem que ninguém lembre disso.
>
> **A máquina é uma VM Linux controlada pela Renove, já existente e com outros usos possíveis.** Isso
> muda uma coisa em relação a um host descartável: a validação **convive** com o que já roda ali. O
> roteiro cria pouco, e limpa exatamente o que criou — nunca o ruleset inteiro, nunca contêineres que
> não sejam os do Compose deste projeto.

## Por que ele precisa existir

A política (hoje em `netops-isolation.sh`, ancorada na `DOCKER-USER`) **carrega, valida e falha fechada** — isso foi verificado. O
**bloqueio efetivo por IP não**, porque a máquina de desenvolvimento é macOS/Docker Desktop, o ambiente
que o próprio ADR declara não homologado.

Uma garantia que nunca roda onde ela vale é uma afirmação. O erro que originou T187 foi concluir, de um
teste que passou, algo que ele não provava; parar agora seria concluir de um teste que sequer rodou.

## Especificação

| Item | Valor | Por quê |
|---|---|---|
| Máquina | **VM Linux controlada pela Renove**, já existente, em servidor da **rede interna** | Capacidade que a organização já tem; provisionar VPS seria custo recorrente sem contrapartida |
| Distro | **Debian 12** ou **Ubuntu 22.04+** | nftables nativo. No Ubuntu, confira se `ufw` está ativo — ver "Se o host já tem firewall" |
| vCPU / RAM / disco | **2 / 4 GB / 20–40 GB** | O piso é o build do Next.js — 2 GB não constrói |
| Docker | **Engine oficial** (`download.docker.com`) | O `docker.io` da distro atrasa e difere no comportamento de rede |
| Firewall | **o que a VM já tem + a tabela do projeto** | Camadas separadas: a limpeza do teste jamais toca o firewall de quem administra a VM |
| Acesso | **SSH por chave**, root bloqueado, senha bloqueada | — |
| Portas alcançáveis na LAN | **apenas 22** | A aplicação é alcançada por túnel SSH a partir da estação, nunca publicada |
| Sub-redes do Compose | `10.240.0.0/24` e `172.31.241.0/24` | Fixadas de propósito, fora da faixa `192.168.0.0/16` usada pela rede interna — colisão entre a bridge do Docker e a LAN produziria "isolamento" que na verdade é rota quebrada |

## Provisionamento

### 1. Conferência da VM existente

Não há criação: a VM já existe. O que existe é uma **conferência**, e ela vem antes de qualquer
comando que mude o host. O checklist completo está no
[runbook](../../docs/runbooks/ambiente-validacao-linux.md).

A VM vive num **servidor da rede interna da Renove**, alcançável por IP privado na LAN e **sem
exposição à internet**. Três consequências:

- **Não há firewall de provedor** a configurar — a barreira de borda é a própria segmentação da rede
  interna, que não é administrada por este projeto.
- **O acesso de recuperação é o console do hipervisor**, não um painel de nuvem. Confirme que você
  consegue abri-lo antes de mexer em `sshd_config` ou em regra de firewall.
- **Não exposto à internet não quer dizer confiável.** O OpenBao continua em modo dev e a aplicação
  continua sem porta publicada: quem está na LAN alcança a VM, e isso basta para a regra valer.

- Distro Debian 12 ou Ubuntu 22.04+, **2 vCPU / 4 GB / 20–40 GB** livres.
- **SSH exclusivamente por chave**, root e senha bloqueados. Se a VM ainda aceita senha, corrija isso
  **antes** — e sem fechar a sessão aberta.
- `sudo` disponível, e **sem TTY** para o usuário que roda a validação.
- Nenhuma porta de aplicação publicada na rede: o acesso à interface é por **túnel SSH**.

### 2. Se o host já tem firewall

Provavelmente tem, e isso é bom — mas exige cuidado que um host recém-criado não exigiria.

- **A tabela do projeto é `inet netops_isolation`**, e só ela é criada e removida pelo roteiro. O que a
  Renove já mantém no host permanece intocado.
- **Ubuntu com `ufw` ativo**: `ufw` escreve em nftables por baixo. Não desative-o — apenas confirme,
  no ruleset registrado pela etapa 5, que as regras convivem. Se não conviverem, a decisão sai da
  medição, não de palpite.
- **Nunca `nft flush ruleset`** neste host: derrubaria o firewall de quem o administra e, com ele, o
  acesso.

### 3. Acesso de recuperação — leia antes de restringir por IP

Restringir o SSH a um IP é a regra certa e é também a forma mais comum de se trancar do lado de fora:
IP muda, e a regra continua valendo.

**Antes de qualquer restrição por IP, confirme como se entra nesta VM sem SSH** — console do
hipervisor, acesso físico, ou o mecanismo que a Renove use. Esse caminho não passa pelo firewall e é o
único de volta quando a regra bloqueia você.

Por esse caminho, para recuperar acesso:

```bash
sudo nft list ruleset                        # veja o que está carregado ANTES de mexer
sudo nft delete table inet netops_isolation  # remove só a tabela do projeto
sudo systemctl restart ssh
```

Se a regra que bloqueou o acesso for do firewall da própria VM, e não da tabela do projeto, quem a
remove é quem administra o host — **não** este roteiro. `nft flush ruleset` resolveria e derrubaria
tudo junto; numa máquina da organização, isso é dano maior que o problema.

### 4. Hardening

O script `bootstrap-host.sh` faz os passos abaixo de forma idempotente. Ele **não** aplica restrição por
IP: essa é decisão sua, tomada depois de confirmar o acesso de recuperação.

**Numa VM que já é de alguém, leia o script antes de rodá-lo.** Ele cria usuário, mexe em `sshd_config`,
instala pacotes e carrega uma tabela `inet netops_host`. Se a VM já tiver equivalentes — e é provável —,
rode apenas as etapas que faltam, à mão. O script é conveniência, não obrigação.

| Passo | O que faz |
|---|---|
| Usuário | cria `netops` com sudo, sem senha, com sua chave pública |
| SSH | `PermitRootLogin no`, `PasswordAuthentication no`, `KbdInteractiveAuthentication no` |
| Atualizações | `unattended-upgrades` para patches de segurança |
| `fail2ban` | corta o ruído de fundo no SSH |
| nftables de borda | `input` com policy `drop`: só `lo`, `established,related` e `tcp/22` |
| Docker | Engine oficial, do repositório da Docker |

**O firewall de borda e a política do projeto são tabelas separadas** (`inet netops_host` e
`inet netops_isolation`). Separadas de propósito: `apply.sh` e o `trap` de limpeza mexem só na segunda,
e derrubar a política de isolamento nunca derruba o SSH.

## Docker × nftables — o ponto de maior risco

No Debian 12 o Docker usa `iptables-nft` e mantém tabelas próprias. A política do projeto faz hook em
`forward` com `priority filter`. **A ordem efetiva entre as duas só se conhece medindo.**

É o que `validate-environment.sh` faz na etapa 5, e é a razão principal desta máquina existir. Se a
prioridade não bastar, o ajuste conhecido é ancorar as regras na cadeia `DOCKER-USER`, que o Docker
consulta antes das suas próprias — **mas isso é conclusão a tirar da medição, não antes dela.**

## O que nunca sobe para o repositório

`.env`, chaves privadas, certificados, tokens do OpenBao. Tudo é gerado **na máquina**, fica **fora do
versionamento** (`.gitignore` e `.gitleaks.toml`, por caminho de artefato) e é **apagado pelo `trap`** de
`validate-environment.sh`, inclusive quando a validação falha no meio.
