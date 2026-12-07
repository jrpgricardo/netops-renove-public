# Modelo de evidência sanitizada — CML e Forti (F1)

Complementa `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md` e stubs PENDING.

---

## 1. Princípios

- Só metadados e vereditos no git; artefatos pesados em `/var/tmp` ou equivalente (**fora** do repo).
- Um arquivo por sessão: `b038-f1-cml-YYYYMMDD.md` ou `b038-f1-forti-YYYYMMDD.md`.
- `gate_id` obrigatório: `SC-CML-R` ou `SC-FTG-R` — nunca SC-134 / SC-134-R / SC-119.
- Incluir `operational_state` final (ver [`operational-states.md`](./operational-states.md)).

---

## 2. Campos comuns (ambos os gates)

| Campo | Obrigatório | Notas |
|-------|-------------|-------|
| `data_utc` | sim | ISO date |
| `gate_id` | sim | SC-CML-R \| SC-FTG-R |
| `resultado` | sim | `pass` \| `fail` \| `aborted` \| `PENDING_AUTH` |
| `operational_state` | sim | Estado terminal ou trilha resumida |
| `auth_sessao_leitura` | sim pós-auth | Quem/quando — **≠** auth escrita F2 |
| `vm_netops` | sim | `.82` / `.81` — onde rodou validate |
| `lab_vm` | sim | `netops-cml-free` \| `netops-fortigate-lab` |
| `device_id` | se Inc 2 | UUID — omitir só em controller-only documentado |
| `credential_alias_ro` | sim | Nome lógico — **nunca** valor |
| `fingerprint_kind` | sim | `tls` \| `ssh` |
| `fingerprint_confirm` | sim | `sim` \| `não` — fail-closed se `não` |
| `discovery_resumo` | se discovery | Modelo/versão — política local para serial |
| `allowlist_status` | sim | **`PROPOSED`** default F1 — ver §4 |
| `sod_policy` | sim | `N/A` (sem plano escrita F1) |
| `mutation_observed` | sim | `não` esperado F1 |

---

## 3. Extensões SC-CML-R

| Campo | Quando | Conteúdo permitido |
|-------|--------|-------------------|
| `cml_sub_alvo` | sim | `controller` \| `iosxe_node` \| `both` |
| `auth_method` | sim | Controller: JWT sessão; nó: `ssh_password` \| `ssh_key` |
| `vendor_platform` | nó IOS-XE | `cisco` / `ios-xe` |
| `validation_attempt_id` | pós-validate | ID plataforma |
| `controller_inventory_note` | controller-only | “labs=N, imagens=M” sem nomes sensíveis se política exigir |

**Proibido**: JWT completo, senha authenticate, dump `/labs`, config IOS-XE, IP bancada além do inventário oficial.

---

## 4. Extensões SC-FTG-R

| Campo | Quando | Conteúdo permitido |
|-------|--------|-------------------|
| `auth_method` | sim | `api_token` (F1 preferido) |
| `vendor_platform` | sim | `fortinet` / `fortios` |
| `validation_attempt_id` | pós-validate | ID plataforma |
| `tls_pin_policy` | sim | ex. “SHA-256 DER truncado registrado” — **sem** FP completo |

**Proibido**: token Forti, header Bearer, dump policy/config, serial completo se política proibir.

---

## 5. Allowlist — PROPOSED nunca auto-aplicada

| Valor `allowlist_status` | Significado |
|--------------------------|-------------|
| **PROPOSED** | Regra/documento de proposta nftables ou env — **não** aplicada por agente/UI sem decisão PM nomeada |
| `applied_named_decision` | Apply ocorreu — exigir ID decisão + evidência before/after sanitizada + `cleanup_confirmed` |
| `not_required` | Validate alcançou alvo sem abrir allowlist host |

F1 **default**: `PROPOSED` ou `not_required`. Auto-apply **proibido** na Autonomia de Laboratório para este prep.

---

## 6. Arquivos no repositório

| Arquivo | Papel |
|---------|-------|
| `sc-cml-r-leitura-PENDING.md` | Placeholder até auth + sessão |
| `sc-ftg-r-leitura-PENDING.md` | idem Forti |
| `b038-f1-leitura-lab-TEMPLATE.md` | Copiar por sessão |
| `README.md` (evidence) | Regras globais commit |

Atualizar stub PENDING para `resultado=PENDING_AUTH` e `operational_state=readiness` ou `credential_pending` conforme o caso.
