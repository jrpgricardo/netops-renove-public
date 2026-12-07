# F1 — higiene operacional pós-sessões (cleanup) · 2026-09-21

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-21T17:06Z |
| agente | Agente 4 — higiene pós SC-CML-R / SC-FTG-R |
| vm_principal | `lab-a` (`.82`) |
| vm_leitura_tags | `netops-e2e-lab` (`.81`) — SSH BatchMode **disponível** (só contagem) |
| tip_repo | `5ad7314` (`docs(f1): evidência SC-CML-R e SC-FTG-R após aliases RO`) |
| commit | **não** (integrador) |
| push | **não** |
| prune / `down -v` | **não** |

> **Não contém** senha, JWT, token, PEM, FP TLS completo, IP de bancada além do inventário oficial, dump bruto, nem valores de `.env`.

---

## Declaração de VMs

```text
Autorizadas (consulta):
  — lab-a (.82) — Compose / PG / OpenBao / host firewall
  — netops-e2e-lab (.81) — só leitura de tags (BatchMode)
Lab alvo (NÃO reautenticado neste ciclo):
  — netops-cml-free (.85)
  — netops-fortigate-lab (.86)
Proibidas: produção · cliente · Internet · prune · down -v · kv get · revelar segredo
```

---

## Veredicto resumido

| # | Check | Resultado |
|---|--------|-----------|
| 1 | `DEVICE_INSTALLATION_ALLOWLIST` vazia | **yes** (empty) |
| 2 | Web recriado após cleanup | **sim** — created `2026-09-21T16:35:25Z` (≈ mtime `.env`) |
| 3 | Sessão SC-CML-R / SC-FTG-R **ativa** | **não** (dirs fixture residual; sem processo/lock) |
| 4 | Regras/tags temporárias F1 (iptables/nft) | **0** matches (`.82` e `.81`) |
| 5 | Egress / callback / publish temporário F1 | **0** matches |
| 6 | Aliases RO metadata | `cml-controller-ro` + `fortigate-lab-ro` **presentes**; `cml-iosxe-lab-ro` **ausente** |
| 7 | Aliases WRITE F1 | **ausentes** (0) |
| 8 | `rb5009-lab-write` | **status=revogada** |
| 9 | B-037-E3 | **PENDING_OFFLINE** (backlog + evidência) |

**Higiene pós-sessão F1: OK** (allowlist/firewall/egress limpos; web recreate alinhado; sem WRITE F1; RO canônicos no estado esperado).

---

## 1. `DEVICE_INSTALLATION_ALLOWLIST`

| Item | Valor |
|------|--------|
| Arquivo | `deploy/compose/.env` (mode 600) |
| Chave presente | **yes** |
| Valor vazio | **yes** |
| Outros valores `.env` | **não impressos** |

---

## 2. Compose / web recreate

| Serviço | Status | CreatedAt (UTC) |
|---------|--------|-----------------|
| openbao | Up · healthy | 2026-09-17 (persistente) |
| postgres | Up · healthy | 2026-09-17 (persistente) |
| redis | Up | 2026-09-17 (persistente) |
| worker | Up | 2026-09-21T16:33:58Z |
| **web** | Up | **2026-09-21T16:35:25Z** |

| Correlação | Valor |
|------------|--------|
| mtime `.env` | 2026-09-21 16:35:24 |
| web `Created` | 2026-09-21T16:35:25Z |
| Interpretação | recreate web **após** limpeza da allowlist (alinhado a evidências B-038 F1) |

Sem `docker compose down -v` / prune neste ciclo.

---

## 3. Sessões SC-CML-R / SC-FTG-R

### `/run/netops`

| Host | Presente |
|------|----------|
| `.82` | **no** |
| `.81` | **no** |

### `/tmp/netops-f1-*` (metadados)

| Host | Dirs/artefatos | Sessão **ativa**? |
|------|----------------|-------------------|
| `.82` | **yes** — 2 dirs de sessão + 4 git bundles E2E/resume | **não** |
| `.81` | **yes** — 3 git bundles E2E (sem dirs de sessão) | **não** |

#### Flags das dirs de sessão em `.82` (sem conteúdo sensível)

| Dir | gate.id | mode | auth.state | aliases.present | firewall_touched | processo/lock |
|-----|---------|------|-----------|-----------------|------------------|---------------|
| `netops-f1-sc-cml-r-session` | `SC-CML-R` | `dry-run` | `PENDING_AUTH` | `no` | `false` | nenhum |
| `netops-f1-sc-ftg-r-session` | `SC-FTG-R` | `dry-run` | `PENDING_AUTH` | `no` | `false` | nenhum |

Interpretação: artefatos de **fixture dry-run** residual em `/tmp` — **não** são sessões RO ativas pós B-038. Bundles `*.bundle` = git bundles de E2E/resume (não runtime de gate).

#### PG write-session (contexto)

| Tabela | Estado |
|--------|--------|
| `automation_sc134_write_session` | 1 linha · status **`revogada`** (RouterOS; fora F1) |

---

## 4. Regras / tags temporárias F1 (host firewall)

Contagem por `grep -ciE 'f1|cml|forti|sc-cml|sc-ftg'` em `iptables-save` / `nft list ruleset` — **sem** imprimir linhas nem IPs.

| Host | iptables matches | nft matches | tags egress/callback F1 |
|------|------------------|-------------|-------------------------|
| `.82` | **0** | **0** | **0** |
| `.81` | (incluído no aggregate SSH) | **0** aggregate | **0** |

`ipset`: indisponível. Estado `/var/lib/netops/*f1*` / allowlist temp: **0** arquivos.

> Nota: tags de **catálogo** em `device.tags` (`lab_f1`, `sc_cml_r`, `sc_ftg_r`) permanecem nos devices RO cadastrados — **não** são regras de firewall temporárias; retenção deliberada do cadastro lab (ver §6).

---

## 5. Egress / callback / publish temporário F1

| Probe | `.82` | `.81` |
|-------|-------|-------|
| Comentários/tags egress F1 | **0** | **0** |
| Callback F1 | **0** | **0** |
| Publish F1 | **0** | **0** |
| Containers label/nome F1 | **0** | N/A |

Nenhum publish/egress/callback temporário indevido F1 residual detectado.

---

## 6. Aliases RO — metadata only

Consulta PG: `SELECT alias, auth_method, status …` — **sem** `vault_path` completo nem valores.  
OpenBao: `bao kv metadata get` / `list` — **sem** `kv get` / `secret/data`.

| Alias | PG | auth_method | status | OpenBao metadata |
|-------|----|-------------|--------|------------------|
| `cml-controller-ro` | **presente** | `api_token` | `ativa` | **PRESENT** |
| `fortigate-lab-ro` | **presente** | `api_token` | `ativa` | **PRESENT** |
| `cml-iosxe-lab-ro` | **ausente** | — | — | **ABSENT** |

Controle RouterOS (fora F1, contexto):

| Alias | auth_method | status | OpenBao metadata |
|-------|-------------|--------|------------------|
| `b5009-lab-ro` | `https_basic` | `ativa` | ABSENT (KV inmem pós-ciclo; PG path set=yes) |

Devices RO F1 retidos (cadastro; sem IPs):

| name | credential_alias | tags |
|------|------------------|------|
| `cml-controller-lab-ro` | `cml-controller-ro` | `lab_f1`, `sc_cml_r`, `cml_sub_alvo:controller` |
| `fortigate-lab-ro` | `fortigate-lab-ro` | `lab_f1`, `sc_ftg_r` |

`authorized_destination`: **3** linhas `kind=host` (valores **não** impressos) — catálogo lab, não regra host nft.

OpenBao: Initialized · unsealed · Storage Type **inmem** · mount `secret/` com `org/` · **2** keys sob `…/credential/` (`cml-controller-ro`, `fortigate-lab-ro`).

---

## 7. Aliases WRITE F1 — confirmação negativa

Probes: `cml-controller-write`, `cml-iosxe-lab-write`, `fortigate-lab-write`, `cml-write`, `fortigate-write`, `fortios-lab-write` (+ ILIKE write∧cml|forti|ftg).

| Fonte | Resultado |
|-------|-----------|
| PG | **0** linhas |
| OpenBao metadata | **ABSENT** (todos) |

**Nenhum** alias WRITE F1 presente.

---

## 8. `rb5009-lab-write`

| Campo | Valor |
|-------|--------|
| alias | `rb5009-lab-write` |
| auth_method | `https_basic` |
| status | **`revogada`** |
| OpenBao metadata | ABSENT (esperado pós reinício inmem; revoke PG permanece) |

---

## 9. B-037-E3 — PENDING_OFFLINE

Somente leitura documental (sem I/O NetOps/AWX/box):

| Fonte | Estado |
|-------|--------|
| `docs/backlog.md` § B-037-E3 | **`PENDING_OFFLINE`** (2026-09-21) |
| `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md` | resultado **`PENDING_OFFLINE`** |
| Nota | revoke OpenBao/PG **≠** prova de remoção WRITE no equipamento; aguarda operador bancada |

---

## Confirmações negativas deste ciclo

| Ação | Feito? |
|------|--------|
| `kv get` / secret-bridge / imprimir `.env` | **não** |
| Auth / probe `.85` / `.86` | **não** |
| Apply allowlist / nftables | **não** |
| prune / `compose down -v` / reset | **não** |
| Commit / push / merge | **não** |

---

## Referências

- `docs/ops/evidence/b038-f1-cml-20260921.md`
- `docs/ops/evidence/b038-f1-forti-20260921.md`
- `docs/ops/evidence/b037-e3-revogacao-offline-write-20260920.md`
- `docs/backlog.md` (B-037-E3)

## Assinatura

- **Agente 4** · `lab-a` · 2026-09-21T17:06Z  
- Evidência sanitizada pronta para o integrador versionar.
