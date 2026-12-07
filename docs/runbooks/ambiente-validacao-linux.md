# Runbook — ambiente Linux de validação de isolamento

**T191/T192 · ADR-0010.** Host **somente de validação** — ver
[`ENVIRONMENT.md`](../../deploy/host-firewall/ENVIRONMENT.md).

**Ambiente**: **VM Linux controlada pela Renove**, já existente, em servidor da **rede interna**
(alcançável por IP privado na LAN). Debian 12 ou Ubuntu 22.04+, Docker Engine
oficial, Compose v2, `nftables`, `sudo`, **2 vCPU / 4 GB RAM / 20–40 GB**.

**VM homologada atual (2026-09-11):** `ubuntu@10.0.64.10` — sync padrão via
`deploy/scripts/sync-to-validation-vm.sh`. O IP anterior `10.0.2.10` aparece só em
relatórios/evidências históricas. **Não** versionar `.env`, tokens, chaves nem certificados
desta VM.

Acesso de recuperação: **console do hipervisor** — confirme que ele abre antes de mexer em SSH
ou firewall.

Por ser uma máquina da organização, e não um host descartável, valem duas regras que não seriam
necessárias numa VPS recém-criada: **nada é executado antes do checklist pré-execução**, e a limpeza
remove **apenas** o que o roteiro criou.

## Checklist pré-execução

Confira **antes** de rodar qualquer comando que mude o host. Cada linha que falhar é motivo de parar,
não de improvisar.

- [ ] Distro Debian 12 ou Ubuntu 22.04+ (`cat /etc/os-release`)
- [ ] 2 vCPU, 4 GB RAM, 20–40 GB **livres** (`nproc`, `free -g`, `df -h /`)
- [ ] `nft` presente e kernel com `nf_tables` (`nft --version`)
- [ ] Docker Engine **oficial** e Compose v2 (`docker --version`, `docker compose version`)
- [ ] `sudo` funciona **sem TTY** para o seu usuário (`sudo -n true`)
- [ ] SSH **só por chave**; root e senha bloqueados
- [ ] Você sabe entrar na VM **sem SSH** (console do hipervisor ou acesso físico)
- [ ] Você anotou o ruleset atual do host (`sudo nft list ruleset`) — é o estado ao qual voltar
- [ ] A tabela `inet netops_isolation` **não** existe ainda (`sudo nft list table inet netops_isolation`)
- [ ] Nenhum serviço em uso ocupa as sub-redes `10.240.0.0/24` e `172.31.241.0/24`, e **nenhuma delas
      colide com a LAN** (`ip route`, `ip -br addr`) — colisão produziria "isolamento" que é rota quebrada
- [ ] Você consegue abrir o **console do hipervisor** desta VM
- [ ] Nenhum Compose deste projeto já rodando (`docker ps`)
- [ ] Ninguém depende desta VM nas próximas duas horas

## Ordem de execução

```bash
# --- uma vez, e SÓ das etapas que a VM ainda não tem ---
sudo ./deploy/host-firewall/bootstrap-host.sh "<sua chave pública SSH>"
# reabra a sessão SSH (grupo docker)

# --- a cada validação ---
./deploy/host-firewall/validate-environment.sh
```

Numa VM já administrada, **leia `bootstrap-host.sh` antes de rodá-lo**: ele cria usuário, altera
`sshd_config`, instala pacotes e carrega uma tabela `inet netops_host`. Se a VM já tem equivalentes,
execute à mão só o que falta.

O script faz tudo e **desfaz tudo**: PKI, credenciais descartáveis, redes, política nftables, quatro
serviços, testes, limpeza. Sai `0` só se as nove etapas passarem.

`--manter` preserva o ambiente para diagnóstico; `--limpar` desfaz depois.

## O que cada etapa prova

| Etapa | Prova |
|---|---|
| 1–2 | PKI reproduzível; `.env` gerado e **ignorado pelo git** — aborta se não estiver |
| 3 | Bridges com nome fixo existem antes da política |
| 4 | Política aplica **e valida**; se recusar, a instalação não sobe (falha fechada) |
| 5 | **Interação Docker × nftables** — ruleset completo registrado nas evidências |
| 6 | Os quatro serviços sobem |
| 7 | **Bloqueio por nome E por endereço IP**; `web:3443` preservado |
| 8 | Worker: uid 10001, sem capabilities, sem variável de banco/cofre, sem acesso ao ruleset |
| 9 | `vitest` reconhece o ambiente como **HOMOLOGADO** e roda os 5 casos |

## Checklist de evidências

Ao final, `.validacao-isolamento.log` (ignorado pelo git) deve conter:

- [ ] `OK app.crt` e `OK worker.crt` — cadeia válida
- [ ] `.env gerado e IGNORADO pelo git`
- [ ] `bridge netops-data0 presente` e `bridge netops-edge0 presente`
- [ ] `ordem das regras correta (nega antes de permitir)`
- [ ] ruleset completo, com as regras do Docker e a tabela `netops_isolation` lado a lado
- [ ] `postgres:5432 BLOQUEADO` e `openbao:8200 BLOQUEADO` **por nome**
- [ ] `postgres <ip>:5432 BLOQUEADO` e `openbao <ip>:8200 BLOQUEADO` **por IP** ← o que importa
- [ ] `web:3443 rota preservada`
- [ ] `worker roda como uid 10001`, `nenhuma capability adicionada`, `sem variável de banco e cofre`
- [ ] `worker não altera nem lê a política que o contém`
- [ ] `ambiente HOMOLOGADO` na saída do vitest
- [ ] limpeza: `tabela removida`, `firewall de borda intacto (SSH preservado)`

**Sem a linha do bloqueio por IP, T188 não é aceita.** Foi exatamente esse o caso que passou
despercebido em 2026-08-27, com o teste por nome verde.

## O que a limpeza NÃO remove

Decisão de 2026-08-27. São **configuração do host homologado**, não artefato de teste — removê-los faria
a próxima validação falhar por pré-condição, e o host deixaria de ser o que foi homologado:

- `/etc/modules-load.d/netops-br_netfilter.conf`
- `/etc/sysctl.d/99-netops-bridge.conf` (`bridge-nf-call-iptables = 1`)

A limpeza remove apenas o que a validação criou: regras com o comentário `netops-isolation:` na
`DOCKER-USER`, contêineres e volumes do Compose, `.env` e a PKI.

## Recuperação

| Situação | Ação |
|---|---|
| Script morreu e deixou regra | `./validate-environment.sh --limpar` |
| Limpeza avisou **regra órfã** | `sudo nft delete table inet netops_isolation` |
| Firewall de borda sumiu | `sudo nft -f /etc/nftables.d-netops-host.nft` |
| **Trancado fora por SSH** | Console do hipervisor → `sudo nft delete table inet netops_isolation`; se a regra for do firewall da VM, quem a remove é quem a administra |
| Bloqueio por IP falhou | Não é falha do teste: a política não está contendo. Ver Docker × nftables no `ENVIRONMENT.md` — o ajuste conhecido é ancorar em `DOCKER-USER`, **depois** de olhar o ruleset das evidências |
| PKI inválida ou corrompida | Ver [Recuperação da PKI](#recuperação-da-pki) abaixo — **nunca** `rm -rf` em `deploy/compose/pki/` |

### Recuperação da PKI

Após e2e ou falha de montagem, `app.crt` ou `worker.crt` podem virar **diretório** em vez de
arquivo PEM — o worker sobe com `IsADirectoryError`. A correção usa **somente** o script versionado
`deploy/compose/pki/issue.sh`.

**Proibido:**

- `rm -rf deploy/compose/pki/*` ou remoção manual de `.crt`/`.key`/`.srl`
- Apagar a CA (`ca.crt` / `ca.key`) sem procedimento de rotação aprovado
- Copiar certificados de outra instalação

**Procedimento aprovado:**

```bash
cd deploy/compose/pki

# 1. Diagnosticar — sem ler conteúdo de chaves privadas
file *.crt *.key
bash issue.sh verify

# 2. Se algum *.crt for "directory", isolar o artefato corrompido (NÃO usar rm -rf):
QUAR="$(mktemp -d /tmp/netops-pki-quarantine.XXXXXX)"
for f in app.crt worker.crt app.key worker.key; do
  [ -e "$f" ] && [ ! -f "$f" ] && mv "$f" "$QUAR/"
done

# 3. Reemitir somente pelo script versionado
bash issue.sh issue      # emite o que faltar; idempotente
# ou, se folhas existem mas estão inválidas:
bash issue.sh rotate     # substitui folhas; preserva CA

# 4. Confirmar
bash issue.sh verify
file *.crt               # todos devem ser "PEM certificate"
```

Se `issue.sh verify` continuar falhando após `rotate`, **pare** e escale — não improvise remoção
manual. Piloto SC-004: ver também [`sc004-piloto.md`](sc004-piloto.md).

**Exceção documentada:** `validate-environment.sh --limpar` remove artefatos PKI **nomeados** com
`rm -f` (não `rm -rf`) e reemite via `issue.sh` como parte da limpeza automatizada de validação
de isolamento — distinto de remoção manual improvisada pelo operador.

## Retenção de evidências de automação (D-5-B-08 · T962)

Execuções governadas (`automation_execution`, resultados de precheck/postcheck e eventos
de trilha associados) têm **retenção padrão de 90 dias** (D-5-B-08).

- Padrão da instalação: `PADRAO_DIAS = 90` em `apps/web/lib/retention/policy.ts`.
- O descarte físico roda **fora da aplicação** — job administrativo ou processo operacional;
  a app não expõe rota de purge ad hoc para evidências de execução.
- Timeout de job AWX: **30 minutos** (`timeout_at` na inserção); o job
  `automation_execution_timeout` no agendador (intervalo **60 s**) aplica a transição e
  audita com `reason: timeout`.
- Na VM de validação, validar ponta a ponta que execuções concluídas permanecem consultáveis
  dentro da janela de 90 dias e que políticas de organização **não encurtam** abaixo desse
  piso quando configuradas (`retention_policy` — regra *nunca encurta*).

## O que NÃO fazer

- **Nunca `rm -rf deploy/compose/pki/`** nem apagar manualmente artefatos da PKI. Use somente
  `deploy/compose/pki/issue.sh` (`verify`, `issue`, `rotate`) conforme [Recuperação da PKI](#recuperação-da-pki).
- **Nunca `nft flush ruleset`** nesta VM. Ela é da Renove: o comando levaria junto o firewall de quem a
  administra e, com ele, o acesso. A limpeza remove **só** `inet netops_isolation`, e é por isso que as
  tabelas são separadas.
- **Não pare nem remova contêineres que não sejam os deste Compose.** A VM pode ter outros usos.
- **Não restrinja o SSH a um IP** sem antes confirmar como se entra sem SSH. IP muda; a regra não.
- **Não promova este host** a staging ou homologação. O OpenBao roda em modo dev.
- **Não copie o `.env`** desta máquina para lugar nenhum. As credenciais são descartáveis por desenho.
