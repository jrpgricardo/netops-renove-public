# SC-FTG-W · Agente C — Integridade HW/AWX — 2026-09-25

**Gate:** `SC-FTG-W` (Address Object)  
**Papel:** Agente C · integridade playbook/catálogo/AWX/TCP  
**VMs:** `lab-a` (`.82`) origem · `netops-e2e-lab` (`.81`) AWX  
**Veredito C:** **FAIL**  
**Códigos factuais:** **`PLAYBOOK_HASH_DIVERGE`** · **`T1422`**

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T11:41Z |
| tip_campanha | `6150ee8` |
| HEAD_evidência | `9652565` (+ docs A/B pós-tip) |
| launch AWX | **não** |
| allowlist / nft apply | **não** |
| I/O Forti `.86` (API/mutação) | **não** (só TCP :443 exato) |
| scan de rede | **não** |
| token/API AWX dump | **não** |

## 1. Saúde AWX Compose (`.81`)

| Container | Status |
|-----------|--------|
| `compose-awx-lab-api-1` | **Up** · `running` · started ~2026-09-25T08:43Z |
| `compose-sim-fortios-policy-1` | **Up** |
| `compose-sim-iosxe-vlan-1` | Exited (fora do escopo F2 Forti) |
| `compose-sim-routeros-vlan-1` | Exited (fora do escopo F2 Forti) |

HTTP local ping AWX (sem credencial): `401` em `:18500` — processo responde; **sem** body/token.

**Check saúde:** **PASS** (API lab Up; sem dump de segredo)

## 2. Hashes — tip / disco / CONTENT_HASHES / container / PG

### Tip `.82` (pins)

| Artefato | hash8 |
|----------|-------|
| disco `lab_fortios_address_object_hw.yml` | `75990095` |
| disco `rollback_fortios_address_object_hw.yml` | `82ed9d79` |
| `CONTENT_HASHES.md` ida HW | `75990095` |
| `CONTENT_HASHES.md` rollback HW | `82ed9d79` |
| pin código `F2_FORTIOS_HW_CONTENT_HASH_PINS` ida | `75990095` |
| pin código rollback | `82ed9d79` |

`./hash_playbooks.sh --check` (`.82`): **PASS** · 14/14 OK

### Container AWX (`.81` · `/app/playbooks`)

| Arquivo | hash8 | vs tip `.82` |
|---------|-------|--------------|
| `lab_fortios_address_object_hw.yml` | `75990095` | **=** |
| `rollback_fortios_address_object_hw.yml` | `82ed9d79` | **=** |
| `lab_fortios_address_object.yml` (sim) | `b82039c0` | **=** |
| `rollback_fortios_address_object.yml` | `861cb462` | **=** |

Inventário no container: grupo `[lab_fortios_address_object_hw]` → host lógico `lab-fortios-hw` · `ansible_connection=local` · **sem IP appliance**.  
Templates em `tower_api.py`: `lab-fortios-address-object-hw` (+rollback) presentes.

### Catálogo PG lab (`.82` · metadados públicos)

| slug | version | hash8 | homologation_status | active | alinhado tip? |
|------|---------|-------|---------------------|--------|---------------|
| `lab-fortios-address-object-hw` | 1 | `80c43bfa` | `homologado` | `t` | **não** (pré-Jinja / pré-T1417) |
| `lab-fortios-address-object-hw-rollback` | 1 | `82ed9d79` | `homologado` | `t` | **sim** |

**Drift ida HW:** tip/`CONTENT_HASHES`/`container` `75990095…` ≠ PG ativo `80c43bfa…`  
→ **`PLAYBOOK_HASH_DIVERGE`** · **`T1422`** (republicar **nova versão**; não sobrescrever).  
**Não** inventado republicação neste ciclo.

Nota factual `.81` clone: YAML em disco/container já no tip `75990095…`; `CONTENT_HASHES.md` no clone `.81` ainda lista `80c43bfa…` (clone/git lag). Fonte de verdade da campanha = tip `.82` + PG `.82`.

## 3. Binding ativo

| lab_class | inventory_name | active | device_id (prefix) |
|-----------|----------------|--------|--------------------|
| `lab_fortios_address_object` | `lab-fortios-hw` | `t` | `13caca0b…` |

**Check binding:** **PASS** · `lab_fortios_address_object` → inventário/playbook HW `lab-fortios-hw`

## 4. Conectividade exata AWX → Forti TCP/443

Destino **conhecido** do lab (hostname lógico `fortigate-lab` / topologia appliance). **Sem** varredura de portas/hosts.

| Origem | Destino | Resultado |
|--------|---------|-----------|
| host `.81` | last_octet=`86` · `ip_len=12` · porta **443** | `tcp_host_to_forti=ok` |
| container `compose-awx-lab-api-1` | same · porta **443** | `tcp_awx_to_forti=ok` |

**Check TCP:** **PASS** · sem I/O autenticado / sem mutação

## 5. Resumo de checks

| # | Check | Resultado |
|---|-------|-----------|
| 1 | AWX Compose Up (`.81`) | **PASS** |
| 2 | `hash_playbooks.sh --check` tip `.82` | **PASS** |
| 3 | Disco / CONTENT_HASHES / pins código alinhados | **PASS** |
| 4 | Hashes no container AWX = tip | **PASS** |
| 5 | Binding `lab_fortios_address_object` → `lab-fortios-hw` | **PASS** |
| 6 | TCP AWX→Forti :443 exato | **PASS** |
| 7 | PG `content_hash` ida HW ≡ tip | **FAIL** · `80c43bfa` ≠ `75990095` |

## Veredito

**FAIL** — runtime HW/AWX/TCP/binding verdes; catálogo PG ida HW **desalinhado** do tip.

| Código | Significado |
|--------|-------------|
| `PLAYBOOK_HASH_DIVERGE` | tip/`CONTENT_HASHES`/container `75990095…` ≠ PG ativo `80c43bfa…` |
| `T1422` | EXTERNAL · `admin_plataforma` republicar **nova versão** homologada (não overwrite) |

## Confirmações

- [x] Sem launch AWX  
- [x] Sem allowlist / apply nft  
- [x] Sem I/O autenticado Forti `.86`  
- [x] Sem scan de rede  
- [x] Sem dump de token/API/`.env`  
- [x] Sem push · sem prune / `down -v`
