# Diagnóstico somente-leitura — carga alta VM (2026-09-14)

**UTC coleta:** ~2026-09-14T15:35–15:38Z  
**Host:** VM Linux validação · **somente leitura** (nada parado/alterado)  
**Limiar coverage (pedido PM):** load1 ≤ 0,75×vCPU (= **3,00**) ∧ load5 ≤ vCPU (= **4,00**)

---

## 1. Host

| Métrica | Valor |
|---------|--------|
| Uptime | ~1 d 12 h |
| vCPU (`nproc`) | **4** |
| load1 / load5 / load15 | **7,94 / 7,64 / 7,34** (pico sob inspeção ~12,8) |
| vs limiar | load1 **~2,6×** acima de 3,0 · load5 **~1,9×** acima de 4,0 → **ALTA** |
| Memória | 3,3 Gi total · ~1,1–1,2 Gi used · ~2,1–2,2 Gi available · swap 327 Mi used / 8 Gi |
| Disco `/` | **83 %** (69 G / 87 G · 15 G livres) |
| Inodes `/` | ~29 % |

`docker system df` **não concluiu** a tempo (API Docker lenta sob carga) — não forçado.

---

## 2. Containers **ativos** (8)

| Nome | Imagem | Projeto Compose | Labels relevantes | Uptime | CPU % | Mem |
|------|--------|-----------------|-------------------|--------|-------|-----|
| `compose-awx-lab-api-1` | `netops/awx-lab-api:0.1.0` | **compose** (`docker-compose.awx-lab.yml`) | compose.service=`awx-lab-api` | ~19 h | **0,08** | 0,9 Mi |
| `compose-sim-iosxe-vlan-1` | `compose-sim-iosxe-vlan` | **compose** | `sim-iosxe-vlan` | ~24 h | **0,16** | 2,4 Mi |
| `compose-sim-fortios-policy-1` | `compose-sim-fortios-policy` | **compose** | `sim-fortios-policy` | ~24 h | **0,12** | 3,7 Mi |
| `festive_matsumoto` | `postgres:16-alpine` | _(nenhum)_ | `org.testcontainers=true` session `c72eea72956c` | ~30 h | **27,5** | 12 Mi |
| `romantic_sanderson` | `openbao/openbao:2.0` | _(nenhum)_ | `org.testcontainers=true` session `65d953e4ab1b` | ~32 h | **4,2** | 30 Mi |
| `exciting_keller` | `postgres:16-alpine` | _(nenhum)_ | TC session `65d953e4ab1b` | ~32 h | **30,5** | 14 Mi |
| `peaceful_saha` | `postgres:16-alpine` | _(nenhum)_ | TC session `5045646c77ea` | ~33 h | **46,5** | 12 Mi |
| `mystifying_meninsky` | `postgres:16-alpine` | _(nenhum)_ | TC session `4b417ebbee87` | ~35 h | **33,1** | 13 Mi |

Volumes: todos os Testcontainers usam **volumes Docker anônimos** (não são volumes nomeados do Compose W3/prod). Rede: `bridge` default.

**Adicional:** ~**125** containers em estado Exited/Created (órfãos Testcontainers acumulados) — não somam CPU agora, mas incham o daemon e o disco.

**Stack `netops-awx-w3-validation`:** **nenhum** container rodando (W3 está down após cleanup dos ensaios).

---

## 3. Processos com maior CPU / pressão

| Processo | Observação |
|----------|------------|
| `dockerd` | ~**20 %** CPU contínuo · ~14 % RAM |
| `containerd` | ~**19 %** CPU |
| `containerd-shim-runc-v2` × vários | ~**4,6 %** cada (um por container ativo) |
| `pg_isready … netops_boot` | picos **>200 %** pontuais — healthcheck dos Postgres TC |
| `bao server -dev` (dentro OpenBao TC) | ~**2 %** (user `usbmux` no host view) |
| `runc exec` | rajadas ao inspecionar/healthcheck |

IO: amostra `iostat` (mesma janela): **%iowait ≈ 0** · idle ~25–27 % · util disco ~2 % → pressão **CPU/system**, não I/O.

---

## 4. Classificação W3 vs outros

| Grupo | Pertence a | Ativos | Papel na carga |
|-------|------------|--------|----------------|
| **W3-AwxReal isolado** (`netops-awx-w3-validation`) | — | **0** | Não contribui agora |
| **Lab AWX padrão** (projeto Compose `compose` + `awx-lab.yml`) | lab compartilhado do repo | 3 | CPU **desprezível** (~0,4 % somado) |
| **Testcontainers órfãos** (Ryuk off / sessão morta) | suítes integração/coverage anteriores | **5** (4 PG + 1 Bao) | **Dominante** (~**142 %** CPU somado nos stats) |
| Prod / inc3a Compose | — | 0 ativos nesta amostra | — |

---

## 5. O que *poderia* parar com segurança (só recomendação — **não executado**)

Premissas: sem `down -v`, sem `volume rm`, sem prune, sem tocar firewall; volumes anônimos TC **não** são banco/Redis/OpenBao de validação Compose persistente.

| Prioridade | Alvos | Seguro? | Afeta W3 / volumes nomeados / validação em andamento? |
|------------|-------|---------|------------------------------------------------------|
| **A (preferida)** | 5 Testcontainers ativos (`festive_matsumoto`, `exciting_keller`, `peaceful_saha`, `mystifying_meninsky`, `romantic_sanderson`) via `docker stop <id>` **sem** `-v` | **Sim**, se não houver `coverage:gate` / `test:integration` **em execução** agora (não há processo pnpm coverage nesta amostra) | Não afeta W3 (down). Volumes = anônimos de sessão TC morta; **não** são PG/Redis/OpenBao do Compose isolado W3 |
| **B** | Lab AWX `compose` (`awx-lab-api` + 2 sims) via `docker compose … stop` (sem `-v`) | Sim para carga (já idle); só necessário se for liberar RAM/portas binds | Não é W3; reinício trivial para próximo ensaio lab |
| **C** | Remover containers **Exited** TC (`docker rm` sem `-v`) | Baixo risco de CPU (já parados); libera metadados/disco leve | Não toca volumes nomeados Compose se não usar `-v` |
| **Evitar** | `prune`, `down -v`, `volume rm`, reinício VM, parar dockerd | **Não** nesta política | Pode destruir estado de validação / PKI / dados |

**Não parar “às cegas”** se no momento do ato houver: coverage/integração ativa, ou stack `netops-awx-w3-validation` no ar.

---

## 6. Estimativa de redução de carga

| Ação | Δ load1 estimado (ordem de grandeza) | Justificativa |
|------|--------------------------------------|---------------|
| Parar 5 TC ativos | **−4 a −8** pontos de load1 (meta: cair para ~2–4) | ~140 % CPU container + healthchecks `pg_isready` + alívio dockerd |
| Só stop lab AWX | **~0** | Já ~0,4 % CPU |
| `docker rm` exited | **~0 CPU**; disco/daemon um pouco mais leves | 125 exited |
| Nada | load permanece **> limiar 3,0** | Coverage continua bloqueado |

Meta pós-A: load1 ≤ 3 e load5 ≤ 4 com alta probabilidade em VM 4 vCPU / 3,3 Gi.

---

## 7. Opções (menos → mais invasiva)

1. **Esperar** — improvável: órfãos TC há 30–35 h com healthcheck contínuo.  
2. **Autorizar stop nomeado dos 5 TC** (`docker stop` lista explícita, sem `-v`) — **recomendado**.  
3. Opcional: `docker compose -f docker-compose.awx-lab.yml stop` no lab padrão (sem `-v`).  
4. Opcional: `docker rm` só containers **Exited** com label `org.testcontainers=true` (sem `-v`).  
5. **Não nesta rodada:** `image/container/volume prune`, `down -v`, reset VM, mexer firewall.

Após (2), reamostrar load; só então `coverage:gate` com `NETOPS_VITEST_SERIAL=1` `TESTCONTAINERS_RYUK_DISABLED=true`.

---

## 8. Recomendação ao PM

A carga alta **não** vem do W3 isolado (está down) nem do lab AWX (idle). Vem de **4 Postgres + 1 OpenBao Testcontainers órfãos** com healthcheck agressivo + overhead dockerd/containerd numa VM de 4 vCPU.

**Próximo passo:** autorização explícita para `docker stop` dos cinco nomes da tabela TC (sem `-v`/prune). Sem isso, coverage permanecerá bloqueado pelo limiar 0,75×vCPU.

---

## 9. Cruzamento com frameworks (subagentes)

- Classificação: `docs/ops/evidence/vm-docker-container-classification.md` ([Classificar stacks Docker VM](58769097-6df1-4345-b541-b6a796f0b042))
- Limiar / alívio: load1 ≤ 0,75×vCPU · load5 ≤ vCPU; ordem esperar → stop órfãos TC → (opcional) Compose idle → **não** restart docker sem pedido ([Critérios carga vs testes](865ad756-6405-49ff-9040-8a09c04092df))

### Aplicação às 8 linhas ativas

| Container | Classe | Ação framework |
|-----------|--------|----------------|
| 5× TC postgres/openbao | Testcontainers órfãos | `seguro_parar` (stop sem `-v`) se PM autorizar |
| 3× `compose-awx-lab-*` | Lab AWX padrão (não W3) | `avaliar` → idle; stop só se autorizado e sem ensaio lab |
| *(ausente)* `netops-awx-w3-validation-*` | W3 | `nao_tocar` quando existir; agora **0** running |
