# Framework — classificação de containers Docker (VM NetOps)

Uso: interpretar `docker ps` / `inspect` / redes **sem** SSH destrutivo. Não autoriza prune, `rm -v`, `down -v` nem restart de daemon.

## 1. Checklist de classificação (por container)

Para cada linha, anotar nesta ordem:

1. **Nome** (`Names`)
2. **Projeto Compose** (label `com.docker.compose.project` ou prefixo do nome)
3. **Rede(s) / bridge** e subnet (se disponível no inspect)
4. **Imagem**
5. **Labels** (`org.testcontainers`, `com.docker.compose.*`)
6. **Classe** (abaixo) + **ação** (`seguro_parar` | `nao_tocar` | `avaliar`)

### Classes

| Classe | Sinais positivos | Exemplo |
|---|---|---|
| **W3-AwxReal** | `com.docker.compose.project=netops-awx-w3-validation`; nome `netops-awx-w3-validation-*`; bridges `awxw3-data0` / `awxw3-edge0` / `awxw3lab0`; subnets `172.31.244/24`, `245/24`, `246/24` | stack isolado W3 |
| **Lab AWX padrão** | nomes `compose-awx-lab-api-1`, `compose-sim-iosxe-vlan-1`, `compose-sim-fortios-policy-1`; projeto tipicamente `compose` ou `awx-lab`; bridge lab ~`netops-awxlab0`; subnet **`172.31.253/24`** (não 244–246) | lab fora do W3 |
| **Testcontainers** | label `org.testcontainers=true` (ou `org.testcontainers.*`); nome `adjective_scientist`; imagens `postgres:*`, `openbao/openbao:*`, `redis:*`; **sem** label Compose | órfãos de gate/integração |
| **Inc3a validation** | projeto / prefixo `netops-inc3a-validation`; volumes `netops-inc3a-validation_pgdata` / `_redisdata` | suíte Inc3a |
| **Compose prod / legado** | projeto `compose` (ou stack principal); serviços `web` / `worker` / `postgres` / `openbao` / `redis`; volumes `compose_pgdata`, `compose_redisdata`; redes prod-like (não awxw3*) | ambiente persistente |
| **Ambíguo** | overlap de nome sem labels; rede compartilhada; job em andamento desconhecido | classificar só após inspect |

**Regra anti-confusão W3 vs Lab:** subnet `253` + nomes `compose-awx-lab-*` / sims = **Lab padrão**, **não** W3. W3 exige projeto `netops-awx-w3-validation` **e** redes `awxw3*`.

## 2. Seguro parar vs não tocar

### `seguro_parar` (somente `docker stop`; sem `rm`, sem volume)

- Testcontainers **confirmados** (`org.testcontainers=*`), **e**
- nenhum gate/job ativo que os use (sessão idle / órfão documentado), **e**
- não anexados a volumes nomeados de Compose (`compose_*`, `netops-inc3a-*`, `netops-awx-w3-*`).

Histórico: stop de órfãos TC preservou `compose_pgdata` / `compose_redisdata` / `netops-inc3a-validation_*`.

### `nao_tocar`

- Qualquer **postgres / openbao / redis** de projeto Compose (`compose`, `netops-inc3a-validation`, `netops-awx-w3-validation`)
- Volumes nomeados: `*_pgdata`, `*_redisdata`, estado W3 em `/tmp/netops-awx-w3-validation*`
- Stack **W3** enquanto validação / gates / resume / SC119 / D611 em andamento
- **Lab AWX padrão** se há ensaio ou allowlist ativa (callback)
- **Inc3a** e **Compose prod** (web/worker/pg/bao/redis) — persistentes; OpenBao prod-like pode ser `-dev` efêmero, mas **não** reiniciar sem pedido
- Qualquer container com **validação em andamento** (script `run-*-validation-gates`, E2E, piloto)

### `avaliar` (pedir confirmação ao PM)

- Nome parece TC mas **tem** label Compose
- Container parado há muito tempo em projeto W3/Lab (stop vs leave-up)
- Carga alta / disco cheio: classificar e **relatar**; ENOSPC ≠ autorização de prune

## 3. Proibições neste framework

- Sem `docker system/volume/image/container prune`, `rm -v`, `compose down -v`, `volume rm`
- Sem SSH/alteração até o agente pai colar dados e o PM autorizar ação nomeada
- Classificar ≠ executar stop: stop só após classe `seguro_parar` **e** autorização explícita do fluxo operacional

## 4. Saída esperada ao classificar um dump

Tabela: `nome | projeto | rede/subnet | classe | ação | motivo (1 linha)`.
