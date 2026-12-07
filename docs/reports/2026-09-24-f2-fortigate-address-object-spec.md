# FR — F2 FortiGate lab · operação tipada `address_object`

**Data:** 2026-09-24 · **Backlog:** B-038 · **Agente:** A (especificação)  
**Incremento F1:** `specs/0047-lab-fortios-leitura` (leitura — **não** expandir escopo F1)  
**Gate F2:** **`SC-FTG-W`** (≠ `SC-FTG-R` · ≠ `SC-CML-IOSXE-W` · ≠ SC-134)  
**Prep anterior:** `docs/reports/2026-09-24-f2-fortigate-prep-spec.md` (Unknown → este FR)  
**Estado:** operação **DEFINIDA** · sessão real **bloqueada** por WRITE ausente · **sem I/O mutador**

> Spec 0047 permanece **F1-only**. Este relatório fixa a operação tipada F2 lab e o
> veredito de prep. Não inventa VDOM, policyid, interface, subnet/IP de bancada nem
> valores de appliance.

---

## Decisão aprovada (substitui Unknown)

| Campo | Valor |
|-------|--------|
| Operação F2 concreta | **`address_object`** |
| `command_class` | **`address_object`** |
| Fluxo canônico | **create** → RO verify **present** → rollback **delete** → RO verify **absent** |
| Anexos | **PROIBIDO** attach a policy / NAT / rota / interface / VDOM / user / cert |
| Gate | **`SC-FTG-W`** |
| Alias WRITE | `fortigate-lab-write` — **ABSENT** (bloqueia sessão real) |
| Veredito deste ciclo | **`PENDING_WRITE_CREDENTIAL`** (operação DEFINED) |

A proposta documental anterior `(fortios, firewall_policy)` / `lab_fortigate_fw_policy`
no prep genérico **não** é a operação F2 HW deste ciclo. Política de firewall permanece
no simulador HTTP existente; F2 appliance lab usa **objeto de endereço** isolado.

---

## Contexto factual (herdado do prep)

| Item | Estado |
|------|--------|
| SC-FTG-R | **PASS** — `docs/ops/evidence/b038-f1-forti-20260921.md` |
| Device | `fortigate-lab-ro` · `fortinet`/`fortios` |
| Host identity | TLS confirmada (anti-TOFU) |
| Alias RO | `fortigate-lab-ro` ativo (`api_token`) |
| Alias WRITE | `fortigate-lab-write` — **ABSENT** |
| Discovery | parcial (hostname/modelo; sem inventar campos) |
| F2 I/O mutador | **Não iniciado** · **proibido** neste ciclo de spec |

---

## FR-AO-01 — Gate e identidade

- ID de gate **`SC-FTG-W`** — nunca reutilizar `SC-FTG-R`, `SC-CML-IOSXE-W`, `SC-134` ou `SC-119`.
- Alvo evidência: appliance FortiOS lab (`netops-fortigate-lab`).
- Pré-requisito duro: evidência RO PASS + HI TLS confirmada + device validado + operação tipada (este FR) + WRITE metadata.

## FR-AO-02 — Par produto e `lab_class`

| Campo | Valor |
|-------|--------|
| Par produto | `(fortios, address_object)` |
| `lab_class` (binding sim / catálogo) | **`lab_fortios_address_object`** |
| `lab_class` HW futuro | Documentar em incremento formal quando playbook HW existir; **não** reutilizar `lab_fortios_policy` / `simulador_fortios_policy` / `lab_fortigate_fw_policy` para esta operação |
| `sod_policy` | **`strict`** — proibido `lab_rbac` |

Simulador HTTP de **policy** (`simulador_fortios_policy` / inventário `lab_fortios_policy`)
**≠** esta operação. Catálogo Phase 5 deve introduzir binding `lab_fortios_address_object`
sem confundir com policy.

## FR-AO-03 — Operação tipada (DEFINIDA)

### Escopo permitido

1. **Create** address object lab (CMDB firewall address / equivalente tipado).
2. **RO verify present** — leitura confirma existência pelo nome lógico.
3. **Rollback delete** — remove o mesmo objeto criado na sessão (escopo ownership).
4. **RO verify absent** — leitura confirma ausência.

### Escopo proibido

- Attach / referência em policy, NAT, rota, interface, VDOM config, user, certificate.
- Qualquer mutação fora do objeto criado na sessão correlacionada.
- Inventar VDOM, policyid, interface, subnet/IP de bancada ou IDs de appliance.

### Parâmetros (valores na sessão futura — não inventar agora)

| Campo | Obrigatoriedade | Nota |
|-------|-----------------|------|
| `object_name` | **obrigatório** (parâmetro) | Nome lógico do objeto; valor só na sessão autorizada |
| `address_type` / `subnet` ou `ip` | **obrigatório** (parâmetro) | Tipo + prefixo/host; valor só na sessão futura |
| `vdom` | **opcional** (`null` se não confirmado) | Preencher **somente** se preflight RO confirmar; senão `null` |
| `justification` | **obrigatório** | Motivo lab auditável |
| `session_id` | **obrigatório** em execução | Sessão server-side F2 Forti (ainda não criada) |
| `backup_ref` | **obrigatório** antes do 1º launch | Referência sanitizada de backup/evidência |
| `correlation_id` | **obrigatório** | Correlação create↔rollback↔checks |
| `ownership_comment` | **obrigatório** | Declara escopo de rollback: **somente** o objeto criado nesta correlação |

### Critério de convergência (futuro 3+1)

| Fase | Critério |
|------|----------|
| Pós-create | RO: objeto **present** (nome lógico) |
| Pós-rollback | RO: objeto **absent** |
| Fail-closed | Sem WRITE / sem sessão / sem HI / sem operação / fora de janela → sem launch |

## FR-AO-04 — Credenciais

| Alias | Papel | Estado |
|-------|--------|--------|
| `fortigate-lab-ro` | RO — retida; pré/pós-check; **não** no launch WRITE | **ativa** |
| `fortigate-lab-write` | WRITE distinta (`api_token` WRITE) | **ABSENT** — criar só via UI/humano |

Enquanto WRITE estiver ABSENT: **proibido** sessão mutadora, allowlist live e launch AWX HW.

## FR-AO-05 — Sessão server-side (modelo)

- Tabela/rota **novas** (ex. `automation_f2_fortios_write_session`) — **≠** SC-134 · **≠** F2 CML.
- Fail-closed sem sessão, fora de janela, sem WRITE, sem HI, sem operação tipada.
- Este ciclo: **operação documentada**; **nenhuma** sessão operacional criada.

## FR-AO-06 — Meta operacional (quando WRITE + catálogo existirem)

- 3 idas verdes + 1 rollback catalogado (create/delete address object).
- Auth sessão escrita datada, distinta da leitura F1.
- Serialização: sem SC-134 RouterOS · sem F2 CML paralelo · sem SC-FTG-R autenticado paralelo na mesma janela mutadora.

## FR-AO-07 — VMs e fronteira

| Papel | VM |
|-------|-----|
| Pré/pós-check / OpenBao / UI | `lab-a` (`.82`) |
| AWX Lab (futuro launch HTTPS) | `netops-e2e-lab` (`.81`) |
| Appliance | `netops-fortigate-lab` (`.86`) — **sem** SSH ubuntu@ · **sem** cofre na appliance (D-F-04) |

**Este ciclo:** **sem** I/O autenticado na `.86`.

## FR-AO-08 — Artefatos desta entrega

| Artefato | Path |
|----------|------|
| Este FR | `docs/reports/2026-09-24-f2-fortigate-address-object-spec.md` |
| Checklist prep (atualizado) | `docs/runbooks/sc-ftg-w-f2-prep-checklist.md` |
| Template evidência | `docs/ops/evidence/f2-fortigate-TEMPLATE.md` |
| Evidência stub ciclo | `docs/ops/evidence/f2-fortigate-address-object-prep-20260924.md` |
| Tasks Phase 4/5 | `specs/0047-lab-fortios-leitura/tasks.md` |
| Backlog | `docs/backlog.md` B-038 |

---

## Phase 5 (catálogo simulador) — intenção

Antes de playbook HW appliance: homologar entrada de catálogo / inventário
**`lab_fortios_address_object`**, playbooks sim create+delete, schema de parâmetros
(`object_name`, tipo/subnet|ip, `vdom` opcional) e hashes — **sem** attach a policy.
Ver tasks **T1408+**.

---

## Veredito de preparação

**`PENDING_WRITE_CREDENTIAL`** — operação tipada **`address_object` DEFINED**;
bloqueio restante: alias metadata **`fortigate-lab-write` ABSENT**.

Não é `PENDING_OPERATION_DEFINITION` (resolvido por este FR).  
Não é `READY_FOR_F2_PRECHECK` mutador: falta WRITE + catálogo/playbook + sessão.  
Não é `BLOCKED` de infraestrutura: F1 RO + HI estão verdes.

---

## Fora de escopo

Policy/NAT/rota/interface/VDOM/user/cert mutação · criar alias WRITE com segredo ·
I/O `.86` neste ciclo · tocar CML/RouterOS · produção · merge/push · inventar valores de appliance.
