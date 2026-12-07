# F1 CML/FortiGate — relatório consolidado do ciclo operacional (2026-09-20)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| tip_main_local | `58adc58` |
| origem | consolidação somente-leitura de evidências e histórico Git já existentes |
| push | **não** (este artefato também **sem** commit nesta tarefa) |
| inventário VM | `docs/runbooks/topologia-vms-netops.md` |

> Este arquivo **não** contém senhas, tokens, JWT, PEM, `.env`, dumps, fingerprints TLS/SSH completos, paths de cofre com valor, nem IP/FQDN de bancada além do inventário oficial de lab.

---

## 1. Resumo executivo

### Objetivo do ciclo

Avançar a preparação técnica **F1** (leitura controlada) para **controller CML** e **appliance FortiGate**, formalizar specs 0046/0047, endurecer validate/discovery/anti-TOFU/UX, aplicar catálogo `0050`, recuperar SSH BatchMode `.80`/`.81`, executar quality gates possíveis, e **não** abrir sessão RO autenticada sem alias.

### Resultado geral

**Parcial com sucesso de engenharia; sessões RO lab não iniciadas.**  
Código, specs, UX, migração `0050`, coverage e E2E F1 (simuladores) foram entregues e integrados localmente em `main`. Gates **SC-CML-R** e **SC-FTG-R** permanecem **`PENDING_AUTH` / `BLOCKED`** por ausência de aliases RO. Queda de energia interrompeu o ambiente; retomada documentada com Compose `.82` restabelecido, coverage reexecutado e E2E F1 verde.

### Escopo efetivamente executado

- Formalização docs/specs 0046 / 0047 / f1-lab-readiness-common  
- Endurecimento worker CML e FortiOS (simuladores + unit)  
- UX readiness F1 + E2E/axe fatia Forti no inventário (Testcontainers)  
- Migração `0050_catalogo_platform_cml.sql` na `.82`  
- Recuperação SSH cliente `.82` → `.80`/`.81`  
- `coverage:gate` na `.80`  
- Playwright F1 na `.81` (pós-reboot)  
- Checklist pré-voo RO + status de aliases (metadata only)  
- Registro B-037-E3 offline (`PENDING_OFFLINE` — `pass` de `93959ff` retratado 2026-09-21)  
- Fail-closed FP não observável com pin conhecido  

### Deliberadamente fora de escopo

- Push / merge remoto / PR  
- Produção, Internet, CIDR amplo, cliente  
- Autenticação em `.85` / `.86`  
- Criação de aliases RO / escrita no OpenBao  
- Apply de allowlist / nftables  
- Escrita em RB5009, CML, nós IOS-XE, FortiGate (policy/NAT/rota/VDOM/interface/usuário/certificado)  
- F2 write  
- Reativação WRITE RouterOS  
- Cópia de `.env` / PKI / volumes entre VMs  
- `prune`, `down -v`, reset destrutivo  

---

## 2. Migração 0050

| Item | Estado |
|------|--------|
| Resultado | **aplicada** (`pass`) |
| VM | `lab-a` (.82) · Compose lab |
| Arquivo | `db/migrations/0050_catalogo_platform_cml.sql` |
| Evidência | `docs/ops/evidence/f1-migracao-0050-20260920.md` |
| Commit suporte imagem | `5b5b26a` — bake de `0050` no `web.Dockerfile` |

### Método usado

1. Rebuild da imagem web com gate de presença do arquivo `0050` (espelha gate 0046).  
2. `docker compose build web` + `up -d --no-deps web` (**sem** `-v`).  
3. Aplicação do SQL alinhado ao migrador oficial (`db/migrate.ts`) em transação sob papel owner via trust local do Postgres do Compose.  
4. Tentativa `pnpm --filter web db:migrate` no contêiner web: **falhou** auth TCP owner (esperado sem `OWNER_URL` no `.env` lab) — contornada pelo caminho trust local documentado.

### Estado de `schema_migrations`

| Verificação (evidência) | Resultado |
|-------------------------|-----------|
| Contém `0050_catalogo_platform_cml.sql` | **sim** |
| Contagem de migrações | **50** |
| `platform.id = cml` (cisco, controller, fase A, porta 443) | **sim** |

### Health pós-operação

| Checagem | Resultado |
|----------|-----------|
| `GET /api/health` | `vivo` (evidência) |
| Serviços Compose | up / healthy (evidência) |

### Lacuna factual

Revalidação de `schema_migrations` **após o reboot** da queda de energia **não** foi reexecutada neste consolidado; estado pós-reboot do catálogo `cml` = **Unknown** (volumes preservados no `up -d` sem `-v` tornam a persistência **provável**, mas não reconfirmada nesta tarefa).

---

## 3. Recuperação SSH `.80` e `.81`

| Item | Valor |
|------|--------|
| Evidência | `docs/ops/evidence/f1-ssh-recovery-20260920.md` |
| Commit | `62f98ac` |
| Resultado | **pass** |

### Estado inicial

`ssh ubuntu@10.0.2.8x` em BatchMode → `Permission denied (publickey)`.

### Diagnóstico

- `Host` aliases em `~/.ssh/config` (`netops-integration` / `netops-e2e-lab`) **não** incluíam o IP nu.  
- Cliente ofertava só `id_*` padrão (ausentes), **não** a IdentityFile lab.  
- `authorized_keys` remoto **já** aceitava a pubkey lab (OK com `-i` / alias).  
- Console Proxmox/libvirt **ausente** em `.82` — correção remota de sshd **não** necessária.

### Correção mínima

Somente no **cliente** `.82`: incluir IPs oficiais da topologia no padrão `Host` (mesma IdentityFile / `IdentitiesOnly`). Backup local fora do git.

### Resultado final

BatchMode OK por alias e por IP para `.80` e `.81`.

### Impacto em coverage e E2E

Desbloqueou sync via git bundle e execução serializada de `coverage:gate` (`.80`) e Playwright F1 (`.81`). Sem a correção, ambos ficavam **bloqueados** por SSH.

---

## 4. Gates por VM

### `.82` — `lab-a`

| Gate | Estado | Nota (evidência / sessão) |
|------|--------|---------------------------|
| typecheck (web) | **executado** (fatia UX F1 / worktree) | Verde na fatia `f1-readiness`; suite completa no tip `58adc58` = **não documentada** |
| lint (web) | **executado** (fatia UX F1) | Idem |
| unit (web F1) | **executado** | 16 testes F1 (unit+contract) reportados na integração |
| contract (web F1) | **executado** | Incluído na fatia acima |
| worker `gates.sh` | **executado** | Pós fail-closed: **339 passed**, coverage worker ~92%, pisos connectors/devices OK (`a20f180` era) |
| `trace:check` | **não executado** / **Unknown** | Sem evidência de corrida neste ciclo consolidado |
| gitleaks | **executado** (fatias) | `no leaks found` em corridas de workstreams; scan global tip `58adc58` = **não reexecutado** nesta consolidação |
| Integração local `main` | **executado** | Merges `--no-ff` specs/CML/Forti/UX |

### `.80` — `netops-integration`

| Gate | Estado | Nota |
|------|--------|------|
| `coverage:gate` | **executado** · **pass** | Tip worktree `c8e2769`; evidência `f1-coverage-gate-20260920.md` (retomada pós-reboot) |
| `test:integration` isolado | **não executado** | Deliberado: coverage já cobre integração |
| Sync tip | git bundle (sem push) | Posterior ao tip `c8e2769` existem commits E2E/docs (`a8198f6`…`58adc58`) **sem** novo coverage documentado |

### `.81` — `netops-e2e-lab`

| Gate | Estado | Nota |
|------|--------|------|
| Playwright `f1-readiness.spec.ts` + axe | **executado** · **pass** (1 passed) | Tip `a8198f6`; Testcontainers/`prepare.ts`; evidência `f1-e2e-readiness-retomada-20260920.md` |
| Compose host `.env` | **ausente** | E2E **não** usou Compose persistente da VM; **não** copiado de outra VM |
| Suite E2E completa do monorepo | **não executado** | Só fatia F1 readiness |

### Serialização

Coverage `.80` e E2E `.81` **não** rodaram em paralelo (evidências explícitas).

---

## 5. Aliases RO

Fonte: `docs/ops/evidence/f1-ro-alias-status-20260920.md` (commit `bd6d33e`) + stubs PENDING.

| Alias lógico | Estado | PENDING_AUTH |
|--------------|--------|--------------|
| `cml-controller-ro` | **ausente** / **não criado** | **sim** |
| `cml-iosxe-lab-ro` | **ausente** / **não criado** | **sim** |
| `fortigate-lab-ro` | **ausente** / **não criado** | **sim** |

Consulta: metadata Postgres + LIST/metadata OpenBao (**sem** `kv get` / secret-bridge).  
Pós-reboot: OpenBao **inmem** vazio; F1 permanece ausente.  
Credenciais **não-F1** observadas em metadata PG (sem valores): `b5009-lab-ro` ativa; `rb5009-lab-write` **revogada**.

---

## 6. Sessão `SC-CML-R`

| Campo | Valor |
|-------|--------|
| Estado | **`PENDING_AUTH` / `BLOCKED`** |
| Evidência stub | `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` |
| Pré-voo | Checklist preparado (`f1-ro-session-preflight-checklist-20260920.md`) — **não** executado como sessão live |
| Fingerprint / anti-TOFU | Código pronto; **sessão live não executada** |
| Validate | **não executado** (lab `.85`) |
| Discovery | **não executado** (lab `.85`); unit/simulador OK |
| Allowlist / trap | **não aplicada** |
| Cleanup | N/A (sem sessão) |
| I/O autenticado `.85` | **zero** |

---

## 7. Sessão `SC-FTG-R`

| Campo | Valor |
|-------|--------|
| Estado | **`PENDING_AUTH` / `BLOCKED`** |
| Evidência stub | `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md` |
| Pré-voo | Checklist preparado — **não** sessão live |
| Fingerprint / anti-TOFU | Código pronto; **sessão live não executada** |
| Validate | **não executado** (appliance `.86`) |
| Discovery | **não executado** (`.86`); unit/simulador OK |
| Allowlist / trap | **não aplicada** |
| Cleanup | N/A |
| Mutação policy / NAT / rota / VDOM / interface / usuário / certificado | **não ocorreu** (sem I/O autenticado nem escrita) |
| I/O autenticado `.86` | **zero** |

---

## 8. Commits e merges locais (ciclo F1 relevante)

`main` local **ahead 76** de `origin/main` no momento da consolidação. **Push: não.**

### Merges `--no-ff` (integração)

| Hash merge | Mensagem | Objetivo | Origem |
|------------|----------|----------|--------|
| `a85691d` | docs(f1): formalizar incrementos CML e FortiGate de leitura | Specs 0046/0047 | `feature/f1-cml-forti-specs` (`dcd4629`) |
| `e4f20f7` | feat(cml): endurecer validate e discovery de leitura | Worker CML | `feature/cml-f1-read-hardening` (`916b149`) |
| `e3610ff` | feat(fortios): endurecer validate e discovery de leitura | Worker Forti | `feature/fortios-f1-read-hardening` (`3343abe`) |
| `1095d90` | feat(web): concluir UX de readiness F1 para CML e FortiGate | UX readiness | `feature/f1-readiness-ux-e2e` (`846bfe2`) |

### Commits principais pós-integração (amostra)

| Hash | Mensagem | Objetivo |
|------|----------|----------|
| `a20f180` | fix(devices): fail-closed quando pin conhecido sem FP observável | Segurança residual |
| `62f98ac` | docs(ops): evidência recuperação SSH BatchMode .80/.81 | SSH |
| `ec454c3` | docs(f1): checklist pré-voo sessões RO CML e Forti | Pré-voo |
| `93959ff` | docs(b037): registrar E3 offline de revogação WRITE RouterOS | B-037-E3 |
| `5b5b26a` | fix(f1): incluir migração 0050 na imagem de laboratório | Bake 0050 |
| `bd6d33e` | docs(f1): status aliases RO CML/Forti sem valores | Aliases |
| `b9e5d6a` | docs(f1): evidência coverage:gate F1 em netops-integration | Coverage |
| `98cdf4f`…`c8e2769` | test/fix E2E F1 inventário | E2E |
| `2ce5cd2` / `a8198f6` | fix(e2e) strict mode + asserção WRITE | E2E pós-reboot |
| `58adc58` | docs(f1): evidência retomada pós-reboot com coverage e E2E | Retomada |

Branches de workstream permaneceram locais nos worktrees (não apagadas nesta consolidação).

---

## 9. Estado de segurança e cleanup

| Item | Estado |
|------|--------|
| Tags temporárias `netops-sc134*` | Ciclo F1 **não** reabriu SC-134; evidências de encerramento RouterOS apontam limpeza prévia — **reconfirmação nftables pós-reboot = Unknown** |
| Allowlists temporárias F1 | **não aplicadas** |
| Sessões temporárias SC-CML-R / SC-FTG-R | **não criadas** |
| Credencial WRITE RouterOS (`rb5009-lab-write`) | **revogada** (metadata PG); B-037-E3 offline **`PENDING_OFFLINE`** (remoção no box **não** provada) |
| Segredo no Git | Evidências proíbem; gitleaks em fatias = **no leaks** |
| OpenBao inmem pós-reboot | KV vazio — **reseed** RO RouterOS pode ser necessário antes de nova leitura (paths PG sem metadata no cofre) |

---

## 10. Pendências reais

| Pendência | Estado |
|-----------|--------|
| Aliases RO `cml-controller-ro` / `cml-iosxe-lab-ro` / `fortigate-lab-ro` | **pendentes** (criar via UI + cofre; sem valor no git) |
| Sessões SC-CML-R / SC-FTG-R | **bloqueadas** até alias + auth D-CML-02 / D-F-02 |
| `B-037-E3` offline | **PENDING_OFFLINE** (2026-09-21) — `pass` documental de `93959ff` retratado; aguarda operador bancada |
| Reseed OpenBao RO RouterOS (`b5009-lab-ro`) | **pendente operacional** pós-reboot inmem |
| Coverage no tip `58adc58` | **não reexecutado** após commits posteriores a `c8e2769` |
| `trace:check` no tip integrado | **não executado** / Unknown |
| Compose `.env` host na `.81` | **ausente** — E2E usou Testcontainers; restaurar `.env` local da VM se stack Compose for necessária (sem cópia entre VMs) |
| F2 write CML/Forti | **somente planejamento** — **não iniciado** |

---

## 11. Confirmações finais

- **Sem push** (histórico local ahead de `origin/main`).  
- **Sem** produção, Internet pública ou CIDR amplo neste ciclo.  
- **Sem** escrita em RB5009, CML, IOS-XE ou FortiGate.  
- **Sem** segredo, backup, token, PEM ou IP sensível versionado nas evidências F1 listadas.  
- **Sem** regra temporária de allowlist F1 residual (nenhuma foi aplicada).  
- **Sem** autenticação nas labs `.85` / `.86`.

---

## Referências de evidência (sanitizadas)

| Artefato |
|----------|
| `docs/ops/evidence/f1-migracao-0050-20260920.md` |
| `docs/ops/evidence/f1-ssh-recovery-20260920.md` |
| `docs/ops/evidence/f1-ro-alias-status-20260920.md` |
| `docs/ops/evidence/f1-ro-session-preflight-checklist-20260920.md` |
| `docs/ops/evidence/f1-coverage-gate-20260920.md` |
| `docs/ops/evidence/f1-e2e-readiness-retomada-20260920.md` |
| `docs/ops/evidence/f1-retomada-pos-reboot-20260920.md` |
| `docs/ops/evidence/f1-ciclo-hardening-20260920.md` |
| `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` |
| `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md` |
| `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md` |
