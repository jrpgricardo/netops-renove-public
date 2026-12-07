# Decisão humana — SC-FTG-W · Address Object (params de sessão)

**Gate:** **`SC-FTG-W`**  
**Operação:** `address_object` (lab)  
**Fases:** A prep/preflight · B sessão real opcional — `docs/runbooks/sc-ftg-w-address-object.md`  
**Cadastro WRITE (UI):** `docs/runbooks/fortigate-lab-write-credential-manual.md`  
**Uso:** preencher **antes** de qualquer create live (Fase B).

> Decisão PM 2026-09-25: params lab abaixo. **Sem** token/senha/IP de bancada neste
> arquivo. Homologação catálogo/AWX HW: prompt separado (Cursor macOSLab) — **sem** sessão
> real até catálogo homologado **e** este formulário completo.

---

## 1. Identificação da decisão

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T05:35Z |
| operador | admin@renove.test |
| aprovador (≠ operador se SoD strict) | executor-lab@renove.test |
| janela_inicio_utc | 2026-09-25T12:00:00Z |
| janela_fim_utc | 2026-09-25T14:00:00Z |
| gate_id | SC-FTG-W |
| command_class | address_object |

---

## 2. Objeto Address (params)

| Campo | Valor | Notas |
|-------|--------|--------|
| object_name | netops-lab-ao-f2-20260925 | Prefixo `netops-lab-` obrigatório |
| object_type | ipmask | |
| address_value | 203.0.113.50/32 | RFC5737 TEST-NET-3 (documentação) — **não** IP de bancada |
| vdom | N/A | Appliance sem VDOM (confirmado) |
| comments_lab | F2 SC-FTG-W lab Address Object only | Sem segredo |

**Fora de escopo (abortar se pedido):** anexar a policy, NAT, rota, interface, VDOM edit, user, cert.

---

## 3. Credencial WRITE

| Campo | Valor |
|-------|--------|
| alias_write | fortigate-lab-write |
| metodo | api_token (WRITE) |
| separado_do_ro | ☑ (≠ fortigate-lab-ro) |
| metadata_presente | ☑ sim |
| ownership_expiry | janela 12:00–14:00Z 2026-09-25; revogar WRITE bind após sessão |
| valor_no_git_chat_evidencia | **proibido** |
| checklist_ui | `fortigate-lab-write-credential-manual.md` |
| binding_temporario_planejado | ☑ só Fase B |

---

## 4. Backup / evidência

| Campo | Valor |
|-------|--------|
| backup_ref | lab-sc-ftg-w-ao-preflight-20260925 |
| evidencia_stub_path | docs/ops/evidence/f2-fortigate-address-object-YYYYMMDD.md |
| precheck_ro_ref | *(preencher na sessão)* |
| postcheck_present_ref | *(preencher na sessão)* |
| postcheck_absent_ref | *(preencher na sessão)* |

---

## 5. Confirmações de escopo

- [x] Operação limita-se a Address Object lab
- [x] **Não** altera policy
- [x] **Não** altera NAT
- [x] **Não** altera rota
- [x] **Não** altera interface
- [x] **Não** altera VDOM (além de selecionar VDOM confirmed|N/A se aplicável ao objeto)
- [x] Fluxo pretendido: create → RO presente → rollback delete → RO ausente
- [x] Sem I/O `.86` até janela live autorizada, formulário completo **e** HW homologado

---

## 6. Assinaturas

| Papel | Nome | UTC |
|-------|------|-----|
| solicitante | admin@renove.test | 2026-09-25T05:35Z |
| aprovador | executor-lab@renove.test | 2026-09-25T05:35Z |
| executor (quando live) | *(PENDING_SOD_EXECUTOR — criar 3º ator ≠ admin@renove.test e ≠ executor-lab@renove.test; SoD strict)* | |

**Estado:** formulário params **PREENCHIDOS** · WRITE metadata **PRESENT** · HW **homologado** ·
TLS **REPIN_OK** (pin `340cd5e8…938e`) · RO cofre **ainda 404** (`PENDING_RO_CREDENTIAL_RESEED`) ·
executor §6 **ainda pendente** (`PENDING_SOD_EXECUTOR`) · janela 12:00–14:00Z **não** expirada ·
pré-voo 2026-09-25T07:56Z → **não** `GO_REAL_SESSION` · **sem** sessão F2.
