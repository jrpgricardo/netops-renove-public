# SC-FTG-W · Agente B — SoD / janela (metadata-only) — 2026-09-25

**Gate:** `SC-FTG-W`  
**Operação:** `address_object` (lab)  
**Fonte:** `docs/runbooks/sc-ftg-w-address-object-human-decision.md`  
**HEAD:** `6150ee8`  
**now_utc:** `2026-09-25T11:39:14Z`  
**VM:** `lab-a` (`.82`)  
**Mutação / user create / sessão / allowlist / AWX:** **não**

---

## 1. Confirmação de params (formulário = aprovados)

| Campo | Formulário | Params aprovados | Match |
|-------|------------|------------------|-------|
| object_name | `netops-lab-ao-f2-20260925` | `netops-lab-ao-f2-20260925` | sim |
| object_type | `ipmask` | `ipmask` | sim |
| address_value | `203.0.113.50/32` | `203.0.113.50/32` | sim |
| vdom | N/A | N/A | sim |
| backup_ref | `lab-sc-ftg-w-ao-preflight-20260925` | `lab-sc-ftg-w-ao-preflight-20260925` | sim |
| janela_inicio_utc | `2026-09-25T12:00:00Z` | `2026-09-25T12:00:00Z` | sim |
| janela_fim_utc | `2026-09-25T14:00:00Z` | `2026-09-25T14:00:00Z` | sim |
| solicitante | `admin@renove.test` | `admin@renove.test` | sim |
| aprovador | `executor-lab@renove.test` | `executor-lab@renove.test` | sim |
| executor §6 | PENDING (texto de pendência) | PENDING | sim |

**Formulário:** params **não** alterados por este agente. §6 executor **ainda** sem login preenchido (PM não preencheu).

---

## 2. Auditoria PG — metadata-only (login / status / role)

Consulta: `app_user` ⋈ `user_membership` ⋈ org/env — **sem** `password_hash`, token, id UUID, segredo.

### Memberships lab (elegíveis)

| login | status | role | org | env |
|-------|--------|------|-----|-----|
| `admin@renove.test` | ativo | `admin_plataforma` | Renove Tecnologia | lab |
| `executor-lab@renove.test` | ativo | `admin_plataforma` | Renove Tecnologia | lab |

**Contagens:** `user_membership` = **2** · `app_user` = **4**

### `app_user` sem membership (não elegíveis SoD lab)

| login | status | nota |
|-------|--------|------|
| `t1278-cb@t` | ativo | **sem** `user_membership` — fora do par org/env lab |
| `t1278-ex@t` | ativo | **sem** `user_membership` — fora do par org/env lab |

**3º ator elegível (membership lab ≠ solicitante e ≠ aprovador):** **ausente**

---

## 3. SoD strict F2 Forti

| Item | Resultado |
|------|-----------|
| Política | `strict` — executor live ≠ solicitante ≠ aprovador |
| solicitante | `admin@renove.test` |
| aprovador | `executor-lab@renove.test` |
| executor candidável | **nenhum** com membership lab distinta dos dois |
| Ação agente | **não** criar user/senha/role/sessão |

**Código SoD:** `PENDING_SOD_EXECUTOR`

---

## 4. Janela vs `date -u`

| Item | Valor |
|------|-------|
| now_utc | `2026-09-25T11:39:14Z` |
| janela | `2026-09-25T12:00:00Z` → `2026-09-25T14:00:00Z` |
| vencida (`now` > fim) | **não** |
| aberta (`início` ≤ `now` ≤ `fim`) | **não** |
| ainda não aberta | **sim** (~21 min até abertura) |

**Código janela:** `PENDING_WINDOW_NOT_OPEN`  
(`PENDING_WINDOW_REAPPROVAL` **não** aplica — fim ainda `14:00:00Z`)  
(`WINDOW_OPEN` **não** — abertura `12:00:00Z` futura)

---

## 5. Códigos B (entrega)

| Código | Aplica |
|--------|--------|
| `PENDING_SOD_EXECUTOR` | **sim** (bloqueador SoD) |
| `PENDING_WINDOW_NOT_OPEN` | **sim** (factual, pré-abertura) |
| `PENDING_WINDOW_REAPPROVAL` | não |
| `WINDOW_OPEN` | não |

**Veredito B:** **não GO** — SoD sem 3º executor elegível; janela ainda não aberta.

---

## Confirmações

- [x] Sem alteração de params da operação  
- [x] Sem alteração do formulário humano  
- [x] Sem create user / senha / role / sessão  
- [x] Sem segredo, hash, token, IP de bancada nesta evidência  
- [x] Sem push  
