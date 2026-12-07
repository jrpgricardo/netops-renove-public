# Feature Specification: Lab CML + IOS-XE leitura (F1)

**Status**: 📋 **Especificação formal** — implementação de código em andamento; sessão RO lab **bloqueada até alias**  
**Data**: 2026-09-20 · **Versão**: 1.0  
**Branch**: `feature/f1-cml-forti-specs`  
**Base**: `main@4bc762b` · **Backlog**: **B-038**  
**Gate**: **SC-CML-R** · **Pacote comum**: `specs/f1-lab-readiness-common/`  
**Artefatos**: `PRODUCT-BRIEF.md`, `spec.md`, `plan.md`, `tasks.md`,
`contracts/permission-matrix.md`, `contracts/api-devices-inc2-cml-delta.md`,
`checklists/requirements.md`, `checklists/quality.md`, `checklists/sc-cml-r-leitura.md`,
`docs/runbooks/sc-cml-r-leitura.md`

> **W0 (especificação) neste pacote.** I/O autenticado no lab CML **não** está concluído:
> não inventar licença, topologia, inventário de labs/nós nem marcar evidência SC-CML-R como `pass`.
> F2 (escrita) **fora**. Incremento **0047** (Forti) avança em paralelo no **código**; I/O autenticado
> CML vs Forti permanece **serializado**.

---

## Visão

Provar, em laboratório declarado (`netops-cml-free` / `.85`), o circuito Inc 2 de **somente leitura**
para dois sub-alvos distintos sob o mesmo gate produto **SC-CML-R**:

1. **Controller CML** — orquestra labs; inventário RO via Product API (JWT); **≠** device VLAN.  
2. **Nó IOS-XE** no lab CML — device NetOps Inc 2 (`cisco` / `ios-xe`); validate/discovery via worker
   `iosxe.py` (`show version`); fingerprint SSH pinado.

**Controller CML ≠ nó IOS-XE ≠ FortiGate appliance (0047).** Evidências e aliases não se misturam
com SC-134 / SC-134-R (RouterOS) nem com SC-FTG-R / SC-119.

---

## Motivação

O piloto RouterOS (**0045** / B-037 plataforma) fechou leitura+escrita lab na RB5009. O roadmap F1
(B-038) exige o mesmo rigor de cadastro → RO → identidade → validate → discovery sanitizada para
CML/IOS-XE **antes** de qualquer escrita F2. Sem spec formal, gates SC-CML-R e stubs PENDING
permanecem órfãos de rastreabilidade T13xx.

---

## User stories

### US-C1 — Distinção controller vs nó (P0)

**Como** operador, **quero** cadastros, tags e evidências que separem controller CML de nó IOS-XE,
**para** não confundir inventário Product API com validate SSH Inc 2.

**Aceite**:
- Evidência com `cml_sub_alvo` ∈ {`controller`, `iosxe_node`, `both`}.
- Nó: vendor/platform `cisco` / `ios-xe`; controller **não** cadastrado como device VLAN.
- Checklist F1 + runbook SC-CML-R referenciados.

### US-C2 — Validate + discovery RO no nó IOS-XE (P0)

**Como** engenheiro, **quero** validate SSH com fingerprint confirmado e discovery sanitizada,
**para** provar o alvo lab antes de F2.

**Aceite**:
- Alias RO lógico (`cml-iosxe-lab-ro`) — **sessão bloqueada até o alias existir no cofre**.
- `host_identity.confirm` explícito (SSH) — sem TOFU.
- Validate → `validate_success`; discovery sem campos proibidos; `mutation_observed=não`.
- Métodos: `ssh_password` / `ssh_key` (`api_token` → incompatível no worker iosxe).

### US-C3 — Inventário controller RO (P1)

**Como** operador, **quero** sessão JWT RO documentada (authenticate → Bearer) para labs/imagens
conforme escopo PM, **sem** start/stop de nós.

**Aceite**:
- Alias lógico `cml-controller-ro`; método JWT sessão — **nunca** JWT completo na evidência.
- Controller-only → `discovery_partial` explícito se nó fora do escopo PM.
- Zero mutação de topologia CML.

### US-C4 — Evidência e cleanup (P0)

**Como** PM, **quero** stub sanitizado SC-CML-R e allowlist só **PROPOSED** (ou `not_required`),
**para** auditar F1 sem vazar segredo.

**Aceite**:
- Stub `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` permanece `PENDING_AUTH` até sessão real.
- Pós-sessão: `b038-f1-cml-YYYYMMDD.md` com modelo `evidence-model-sanitized.md`.
- Se allowlist temporária existir: `cleanup_confirmed`.

---

## Escopo

### Dentro
- Spec/plan/tasks T13xx, contratos (zero permissões novas), checklists, runbook sessão RO.
- Gate **SC-CML-R** e estados F1 (`readiness` → … → `cleanup_confirmed`).
- Reuso Inc 2: device/credential/validate/host_identity (ADR-0016/0019/0020/0021).
- Distinção explícita dos três alvos lab (CML controller / IOS-XE / Forti 0047).
- Paralelismo de **engenharia de código** com 0047; I/O autenticado **serializado**.

### Fora
- Produção / clientes / equipamento não declarado lab.
- Inventário autenticado inventado (licença, labs, nós, imagens) sem sessão RO.
- WRITE CML / start-stop nós / F2 / SC-119 / AWX execute / AWX hardware.
- Playbooks `lab_iosxe_vlan.yml` / `rollback_iosxe_vlan.yml` e simulador HTTP VLAN como caminho SC-CML-R.
- SC-134 / SC-134-R (RouterOS) e SC-FTG-R (Forti).
- Conector CML dedicado **de escrita** no worker (leitura: `cml.py` já em tip).
- Inventário AWX dinâmico para launch (≠ inventário dinâmico RO NetOps).
- Migração de schema / catálogo AWX CML.
- Auto-apply de allowlist/nftables.
- Marcar evidência SC-CML-R como `pass` neste pacote documental.

---

## Critérios de sucesso

| ID | Critério |
|----|----------|
| SC-CML-R-00 | Spec/plan/tasks/contracts/checklists/runbook + PRODUCT-BRIEF formal (este W0) |
| SC-CML-R | (pós-auth + alias) Validate + discovery RO conforme [`gates-sc-cml-r-sc-ftg-r.md`](../f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md); evidência sanitizada; zero mutação |
| SC-CML-R-ISO | (pós-impl) Isolamento org A/B em cadastro/validate (fatia Inc 2) |
| SC-CML-R-SEC | Zero segredo/JWT/FP completo/IP de bancada em git |

**Analogia**: SC-CML-R espelha o papel de SC-134-R (só leitura). **Não** conta meta 3+1.  
**F2** usará IDs novos — nunca reutilizar SC-CML-R.

---

## Dependências

| Artefato | Estado |
|----------|--------|
| Inc 2 device/validate/worker `iosxe.py` | Em `main` — reuso seguro: design 2026-09-21 |
| Worker `cml.py` (controller RO) | Em tip — ≠ `ios-xe` |
| Design leitura nó IOS-XE | `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` |
| ADR-0016 / 0019 / 0020 / 0021 | Aceitas |
| ADR-0034 / 0036 | Aceitas — F1 não abre catálogo AWX CML / VLAN HW |
| `f1-lab-readiness-common` | Gates/estados/evidência |
| B-037 plataforma | Feito; **B-037-E3** **PENDING_OFFLINE** (2026-09-21) |
| Alias RO OpenBao | **Pendente** — bloqueia sessão RO |
| D-CML-02 / D-F-07 | Auth sessão + ratificação IDs — ver formulário F1 |
| 0047 Forti | Paralelo em código; I/O autenticado serializado |

---

## Decisões (rastreio — não inventar aprovação operacional)

| ID | Assunto | Nota neste W0 |
|----|---------|---------------|
| D-CML-01 | Abrir incremento 0046 | **Elevado** por formalização de spec (este pacote) |
| D-CML-02 | Auth sessão leitura CML datada | **Pendente** — bloqueia I/O |
| D-F-07 | Ratificar IDs SC-CML-R / SC-FTG-R | Definidos em `f1-lab-readiness-common`; ratificação PM se exigida no formulário |
| D-B038-SEQ | I/O autenticado CML vs Forti | **Serializar** sessões autenticadas; código pode avançar em paralelo |
| F2 | Escrita CML/IOS-XE | **Fora** — incremento futuro |

---

## Rastreabilidade

- Constitution I, V, VII  
- PRD NetOps MVP · Incremento 2 (dispositivos)  
- Specs `f1-lab-readiness-common`, `0047-lab-fortios-leitura` (parceiro)  
- ADRs 0016, 0019, 0020, 0021, 0034, 0036  
- Backlog **B-038** · **B-037-E3** **PENDING_OFFLINE** (2026-09-21)
- Design nó IOS-XE (F1): `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`
