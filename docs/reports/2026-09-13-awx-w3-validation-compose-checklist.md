# Checklist — Compose isolado de validação AWX W3

**Data:** 2026-09-13 (proposta) · **as-built:** 2026-09-14  
**Escopo:** `COMPOSE_PROJECT_NAME=netops-awx-w3-validation` — stack prod-like + lab AWX sem tocar prod, inc3a nem clone irmão.

## As-built (fonte de verdade)

A proposta abaixo (subnets 243/244/245, bridges `w3val-*`, script allowlist separado) foi **supersedida** pela implementação executada na VM. Evidência: `docs/reports/2026-09-13-awx-w3-validation-gates.md`.

| Item | As-built |
|---|---|
| Prod-like overlay | `deploy/compose/docker-compose.awx-w3-validation.yml` |
| Lab overlay (edge external) | `deploy/compose/docker-compose.awx-lab-w3-validation.yml` |
| Estado efêmero | `/tmp/netops-awx-w3-validation` via `awx-w3-validation-env.sh` |
| Orquestrador | `run-awx-w3-validation-gates.sh` (+ resumes `awx-w3-resume-*.sh`) |
| Allowlist | `deploy/host-firewall/awx-lab-callback-allowlist.sh` com env `NETOPS_AWX_*` / tags `netops-awxw3-callback:*` (não há script W3 separado) |
| Subnets | data `172.31.244/24` (`awxw3-data0`), edge `172.31.245/24` (`awxw3-edge0`), lab `172.31.246/24` (`awxw3lab0`) |
| Binds host | web `127.0.0.1:23000`; lab `28500/28470/28480` |
| T1081 / T1083 / T1084 | **PASSOU**; T1082 coverage adiado por carga |

Risco R-4 (lab apontar `compose_netops-edge` sem override) **mitigado** pelo overlay `awx-lab-w3-validation.yml`.

O restante deste documento é a **proposta original** do checklist (histórico); não usar como receita de up.

---

## 1. Arquivos a criar (proposta — obsoleta)

### 1.1 Overrides e novos arquivos Compose

| Arquivo | Propósito |
|---|---|
| `deploy/compose/docker-compose.awx-w3-validation.yml` | Override do `docker-compose.yml` para o stack prod-like W3: substitui bridges (`w3val-data0`, `w3val-edge0`), subnets (243/244), portas alternativas e volumes com nomes de projeto W3. Nunca combinar com `docker-compose.awx-lab.yml` via `-f`. |
| `deploy/compose/docker-compose.awx-w3-lab-override.yml` | Override do `docker-compose.awx-lab.yml` para W3: muda referência `netops-edge external.name` de `compose_netops-edge` para `netops-awx-w3-validation_netops-edge`; troca bridge interna do lab para `w3val-awxl0` (subnet 172.31.245.0/24) evitando colisão com o projeto awx-lab padrão se rodar simultaneamente. |
| `deploy/compose/awx-lab/.env.w3-validation.example` | Exemplo do `.env` efêmero W3 (nunca versionado o real). Valores gerados na sessão; não copiar de outro clone. |

### 1.2 Scripts de validação

| Arquivo | Propósito |
|---|---|
| `deploy/compose/tests/awx-w3-validation-env.sh` | Gera `NETOPS_AWX_W3_STATE_DIR` em `/tmp/netops-awx-w3-validation-<timestamp>/` com `.env`, `pki/`, `claim-keys/`. Análogo a `inc3a-validation-env.sh`. **Não toca** `deploy/compose/.env` nem volumes do stack legado. |
| `deploy/compose/tests/run-awx-w3-validation-gates.sh` | Orquestra subida serial W3 (PKI → prod-like up → migrações → seed `service_identity` + audiência → lab up → T1028 apply → ensaio → T1028 remove). `trap` garante remoção da allowlist mesmo em falha. Análogo a `run-inc3a-validation-gates.sh`. |

### 1.3 Firewall / allowlist

| Arquivo | Propósito |
|---|---|
| `deploy/host-firewall/awx-w3-callback-allowlist.sh` | Variante de `awx-lab-callback-allowlist.sh` com subnets W3 hardcoded: `172.31.245.0/24 → 172.31.244.0/24 TCP dport 3443`. O script original usa `172.31.253 → 172.31.241` (subnets de prod/lab padrão). Mesma lógica de `apply | remove | status`, mesmos comments `netops-awxlab-callback:*`. |
| `deploy/host-firewall/tests/allowlist-validacao-awx-w3.conf` | Tabela de teste do allowlist W3 (análoga a `allowlist-validacao-reconciliacao.conf`). |

### 1.4 Nenhum arquivo de código de aplicação

Nenhum arquivo em `apps/`, `packages/`, `specs/` precisa ser criado ou alterado para esta validação. O código de launch, callback e seed já existe no repo.

---

## 2. Subnets propostas

Todas as subnets em uso no repositório (levantadas dos Compose files):

| Subnet | Bridge | Projeto |
|---|---|---|
| 10.240.0.0/24 | `netops-data0` | `compose` (prod data) |
| 172.31.241.0/24 | `netops-edge0` | `compose` (prod edge) |
| 172.31.242.0/24 | — | testes devices (mencionada em comentário awx-lab) |
| 172.31.250.0/24 | `inc3a-data0` | `netops-inc3a-validation` |
| 172.31.251.0/24 | `inc3a-edge0` | `netops-inc3a-validation` |
| 172.31.252.0/24 | `inc3a-cli0` | `netops-inc3a-validation` |
| 172.31.253.0/24 | `netops-awxlab0` | `netops-awx-lab` (padrão) |

### Subnets W3 (distintas de todas as acima)

| Subnet | Bridge | Rede Compose | Projeto |
|---|---|---|---|
| **172.31.243.0/24** | `w3val-data0` (11 chars ✓) | `netops-data` | `netops-awx-w3-validation` |
| **172.31.244.0/24** | `w3val-edge0` (11 chars ✓) | `netops-edge` | `netops-awx-w3-validation` |
| **172.31.245.0/24** | `w3val-awxl0` (11 chars ✓) | `netops-awx-lab` (override) | `netops-awx-w3-lab` |

**IFNAMSIZ check:** limite = 15 caracteres. Os três nomes propostos têm 11 caracteres cada. ✓

---

## 3. Variáveis obrigatórias do `.env` efêmero

### 3.1 Stack prod-like (`COMPOSE_PROJECT_NAME=netops-awx-w3-validation`)

Gerar em execução — nunca copiar de outro clone ou de `.env` de produção.

```dotenv
# Banco
APP_DB_PASSWORD=<uuid gerado>
POSTGRES_PASSWORD=<uuid gerado>         # superusuário postgres
NETOPS_ADMIN_PASSWORD=<uuid gerado>     # netops_admin (maintenance)

# OpenBao (dev mode no lab — root token efêmero)
BAO_APP_TOKEN=<uuid gerado>

# Claims
CLAIM_AUDIENCE=netops-w3-validation-<uuid>
AWX_CALLBACK_CLAIM_AUDIENCE=netops-w3-awx-cb-<uuid>   # NUNCA igual a CLAIM_AUDIENCE

# Rede
CONNECTOR_ALLOWLIST=172.31.244.1        # gateway da edge W3
TRUSTED_PROXIES=
```

### 3.2 AWX lab override (`COMPOSE_PROJECT_NAME=netops-awx-w3-lab`)

```dotenv
AWX_LAB_API_TOKEN=<uuid gerado>         # Bearer da web → lab controller
AWX_LAB_SIM_TOKEN=<uuid gerado>         # Bearer dos playbooks (simuladores, não é credencial real)

# Callback mTLS — URL interna via rede W3 edge
AWX_LAB_CALLBACK_URL=https://web:3443/api/internal/automacao/awx/callback

# Portas loopback alternativas (evitar colisão com lab padrão em :18500/18470/18480)
AWX_LAB_API_PUBLISHED_PORT=28500
AWX_LAB_SIM_IOSXE_PUBLISHED_PORT=28470
AWX_LAB_SIM_FORTIOS_PUBLISHED_PORT=28480
```

> **Bind**: Sempre `127.0.0.1:<porta>` — nunca `0.0.0.0`. Conforme configuração já existente no `docker-compose.awx-lab.yml`.

---

## 4. Ordem de `up` — prod-like + lab

A regra é absoluta: **nunca** `-f docker-compose.yml -f docker-compose.awx-lab.yml` no mesmo comando. São dois projetos Compose separados, como o comentário no topo do `docker-compose.awx-lab.yml` já documenta.

```bash
## ── 0. Preparação ─────────────────────────────────────────────────
export W3_STATE_DIR=/tmp/netops-awx-w3-validation-$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$W3_STATE_DIR"/{pki,claim-keys}
source deploy/compose/tests/awx-w3-validation-env.sh  # gera $W3_STATE_DIR/.env

## ── 1. PKI (antes de qualquer docker compose up) ─────────────────
cd deploy/compose/pki
NETOPS_STATE_DIR="$W3_STATE_DIR" bash issue.sh
# Emite: web (app.crt/key), worker (worker.crt/key), awx-lab (awx-lab.crt/key), CA
cd -

## ── 2. Stack prod-like W3 ────────────────────────────────────────
COMPOSE_PROJECT_NAME=netops-awx-w3-validation \
  docker compose \
    -f deploy/compose/docker-compose.yml \
    -f deploy/compose/docker-compose.awx-w3-validation.yml \
    --env-file "$W3_STATE_DIR/.env" \
  up -d

## ── 3. Migrações ─────────────────────────────────────────────────
COMPOSE_PROJECT_NAME=netops-awx-w3-validation \
  docker compose \
    -f deploy/compose/docker-compose.yml \
    -f deploy/compose/docker-compose.awx-w3-validation.yml \
    --env-file "$W3_STATE_DIR/.env" \
  run --rm web pnpm db:migrate

## ── 4. Seed: service_identity awx-lab + AWX_CALLBACK_CLAIM_AUDIENCE ──
# Inserir no banco W3 a identidade mTLS do lab (CN=awx-lab, OU=Servico, O=NetOps)
# com authorized_actions: [awx.callback].
# Executar via script de seed ou SQL direto no container postgres W3.
# Não versionar o seed com credenciais reais.

## ── 5. Stack AWX lab W3 ──────────────────────────────────────────
# Projeto separado, -f APENAS entre arquivos lab; NUNCA com docker-compose.yml
COMPOSE_PROJECT_NAME=netops-awx-w3-lab \
  docker compose \
    -f deploy/compose/docker-compose.awx-lab.yml \
    -f deploy/compose/docker-compose.awx-w3-lab-override.yml \
    --env-file "$W3_STATE_DIR/awx-lab.env" \
  up -d --build

## ── 6. Allowlist T1028 (VM, sudo) ───────────────────────────────
# trap para remoção automática em falha (ver run-awx-w3-validation-gates.sh)
sudo bash deploy/host-firewall/awx-w3-callback-allowlist.sh apply

## ── 7. Ensaio ────────────────────────────────────────────────────
# T1081: curl callback / launch manual
# T1082: pnpm --filter web coverage:gate (load1 ≤ ncpu)
# T1083: NETOPS_AWX_LAB_E2E=1 pnpm --filter web test:e2e

## ── 8. Teardown (NÃO usar -v, NÃO prune) ────────────────────────
sudo bash deploy/host-firewall/awx-w3-callback-allowlist.sh remove
COMPOSE_PROJECT_NAME=netops-awx-w3-lab  docker compose -f deploy/compose/docker-compose.awx-lab.yml -f deploy/compose/docker-compose.awx-w3-lab-override.yml down
COMPOSE_PROJECT_NAME=netops-awx-w3-validation docker compose -f deploy/compose/docker-compose.yml -f deploy/compose/docker-compose.awx-w3-validation.yml down
# volumes são preservados (sem -v) para inspeção forense se necessário
```

---

## 5. Riscos

### R-1 — IFNAMSIZ (limite de 15 chars no nome da bridge)
Cada rede Compose com `com.docker.network.bridge.name` fixo deve ter ≤ 15 caracteres.  
Os nomes propostos (`w3val-data0`, `w3val-edge0`, `w3val-awxl0`) têm 11 chars. ✓  
**Verificar antes de subir:** `ip link show | grep w3val` — se aparecer, a sessão anterior não foi derrubada.

### R-2 — Colisão de bridge com projeto existente
O stack `compose_*` (produção) usa bridges `netops-data0` e `netops-edge0`. Se o override W3 **não** substituir essas bridges, o Docker recusará a subida com `network name already used`.  
O `docker-compose.awx-w3-validation.yml` **deve** declarar `driver_opts.com.docker.network.bridge.name: w3val-data0` e `w3val-edge0` para ambas as redes, sobrescrevendo os nomes fixos do `docker-compose.yml` base.

### R-3 — DOCKER-USER: allowlist aponta para subnet errada
O script `awx-lab-callback-allowlist.sh` usa `172.31.253.0/24 → 172.31.241.0/24` (lab padrão → prod edge). Para o W3 validation a allowlist deve usar `172.31.245.0/24 → 172.31.244.0/24`. Aplicar o script errado cria regra que não funciona (sem ruído de erro) — ensaio falha silenciosamente.  
**Mitigação:** usar `awx-w3-callback-allowlist.sh` dedicado e verificar com `status` antes de ensaiar.

### R-4 — `external: true` apontando para rede errada
O `docker-compose.awx-lab.yml` referencia `name: compose_netops-edge`. Sem o override W3, o `awx-lab-api` tentará se conectar à edge do projeto `compose` (produção), não à edge W3. Se prod não estiver de pé, a subida do lab falhará com `network not found`. Se prod estiver de pé, o lab se conecta ao ambiente errado — sem aviso.  
**Mitigação:** o `docker-compose.awx-w3-lab-override.yml` **deve** conter `networks.netops-edge.name: netops-awx-w3-validation_netops-edge`.

### R-5 — Disco / ENOSPC
Os serviços `awx-lab-api`, `sim-iosxe-vlan` e `sim-fortios-policy` são buildados na subida (`--build`). Junto com postgres, openbao e worker, a sessão pode consumir vários GB de camadas de imagem.  
**Protocolo per CLAUDE.md:** antes de subir, verificar `df -h` e `docker system df`. Se cheio, parar e apresentar diagnóstico — **nunca** executar `prune` sem autorização explícita.

### R-6 — Colisão de volumes entre sessões
Com `COMPOSE_PROJECT_NAME=netops-awx-w3-validation`, os volumes ficam como `netops-awx-w3-validation_pgdata` e `netops-awx-w3-validation_redisdata` — distintos de `compose_pgdata`. Mas se a mesma sessão W3 for repetida sem teardown, o Postgres sobe com dados da sessão anterior. A confirmação de estado efêmero exige `docker volume inspect netops-awx-w3-validation_pgdata` antes de subir.

### R-7 — Portas loopback conflitantes
O lab padrão publica `:18500`, `:18470`, `:18480` em `127.0.0.1`. Se o lab padrão (`netops-awx-lab`) estiver ativo simultâneamente, o W3 lab (projeto `netops-awx-w3-lab`) precisa de portas alternativas. O `.env.w3-validation.example` propõe `:28500`, `:28470`, `:28480`.

---

## 6. Critérios de aceite T1081 / T1082 / T1083

### T1081 — Callback live lab → web:3443 (`[V]` VM)

| Critério | Evidência esperada |
|---|---|
| Stack prod-like W3 sobe saudável | `docker compose ps` mostra web, worker, postgres, openbao, redis `healthy` / `running` |
| Seed `service_identity` awx-lab gravado | `SELECT subject_dn, authorized_actions FROM service_identity WHERE cn='awx-lab'` retorna `CN=awx-lab,OU=Servico,O=NetOps` e `["awx.callback"]` |
| `AWX_CALLBACK_CLAIM_AUDIENCE` configurado | Variável distinta de `CLAIM_AUDIENCE` definida no `.env` W3 e visível no container web |
| Callback com claim correta + mTLS → 2xx | `curl --cert awx-lab.crt --key awx-lab.key --cacert ca.crt -X POST https://web:3443/api/internal/automacao/awx/callback -H 'x-service-claim: <claim_awx>' -d '{"execution_id":...}'` → 200/204 |
| Claim de worker rejeitada | Mesmo endpoint com `x-service-claim` de claim worker → 401 com motivo de purpose/audiência |
| Replay `execution_id` divergente → recusa | Segunda chamada com mesmo `execution_id` → 409 ou 4xx |
| Simuladores **sem** IP em `w3val-edge0` | `docker network inspect netops-awx-w3-validation_netops-edge` não mostra `sim-iosxe-vlan` nem `sim-fortios-policy` |

### T1082 — `coverage:gate` com load1 ≤ ncpu (`[V]` VM)

| Critério | Evidência esperada |
|---|---|
| Load médio aceitável | `uptime` mostra load1 ≤ nproc antes de disparar |
| Gate passa sem afrouxamento | `pnpm --filter web coverage:gate` verde; nenhuma linha de threshold reduzida |
| Limites audit-latency intactos | Sem alteração em `vitest.config.ts` ou `packages/contracts/` |
| Fecha T1065 e T1072 | Relatório final menciona T1065/T1072 como resolvidos |

### T1083 — E2E/axe SC-119 com `NETOPS_AWX_LAB_E2E=1` (`[E]` VM)

| Critério | Evidência esperada |
|---|---|
| Depende de T1081 completo | SC-119 só roda após callback live verificado |
| VLAN (IOS-XE) ida + rollback | `spec automacao-awx-lab-sc119.spec.ts` VLAN: pass |
| FortiOS firewall_policy ida + rollback | `spec automacao-awx-lab-sc119.spec.ts` FortiOS: pass |
| axe zero violations | Nenhuma violação de acessibilidade no fluxo |
| Fecha T1066 e T1074 | Relatório final menciona T1066/T1074 como resolvidos |

---

## Rastreabilidade

- ADR-0033 (AWX dedicado lab), ADR-0034 (inventário controlado), ADR-0035 (token OpenBao), ADR-0036 (simuladores antes de hardware)
- D-6-02 A (stacks separados), D-6-08 (allowlist T1028), D-6-11 (10 idas + 4 rollbacks), D-6-12 A (pin de imagem)
- T1081, T1082, T1083, T1084, T1085, T1086 (`specs/0044-automacao-governada-awx-real/tasks.md` Phase 3)
- `deploy/compose/tests/w3-awx-real-vm-serial.sh` — base do orquestrador serial já existente
- `docs/runbooks/awx-lab-operacao.md`, `awx-lab-pki-callback.md`, `awx-lab-allowlist-proposta.md`
