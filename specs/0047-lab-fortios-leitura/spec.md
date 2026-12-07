# Feature Specification: Lab FortiOS leitura (F1)

**Status**: 📋 **Especificação formal** — implementação de código em andamento; sessão RO lab **bloqueada até alias**  
**Data**: 2026-09-20 · **Versão**: 1.0  
**Branch**: `feature/f1-cml-forti-specs`  
**Base**: `main@4bc762b` · **Backlog**: **B-038**  
**Gate**: **SC-FTG-R** · **Pacote comum**: `specs/f1-lab-readiness-common/`  
**Artefatos**: `PRODUCT-BRIEF.md`, `spec.md`, `plan.md`, `tasks.md`,
`contracts/permission-matrix.md`, `contracts/api-devices-inc2-forti-delta.md`,
`checklists/requirements.md`, `checklists/quality.md`, `checklists/sc-ftg-r-leitura.md`,
`docs/runbooks/sc-ftg-r-leitura.md`

> **W0 (especificação) neste pacote.** I/O autenticado na appliance Forti **não** está concluído:
> não inventar VDOM, inventário de policy, licença nem marcar evidência SC-FTG-R como `pass`.
> F2 (escrita) **fora**. Incremento **0046** (CML) avança em paralelo no **código**; I/O autenticado
> Forti vs CML permanece **serializado**.

---

## Visão

Provar, em laboratório declarado (`netops-fortigate-lab` / `.86` — **appliance FortiOS**), o
circuito Inc 2 de **somente leitura** sob o gate produto **SC-FTG-R**:

- Cadastro device `fortinet` / `fortios`  
- Credencial RO `api_token` (alias lógico `fortigate-lab-ro`) via OpenBao em VM **Linux** NetOps  
- TLS fingerprint pinado + `host_identity.confirm`  
- Validate `GET …/api/v2/monitor/system/status` via worker `fortios.py`  
- Discovery sanitizada (hostname/model/version — sem token/dump)

**FortiGate appliance ≠ controller CML ≠ nó IOS-XE.** Sem SSH `ubuntu@`, sem Compose/Git/OpenBao
na caixa `.86`. Evidências ≠ SC-134 / SC-134-R / SC-CML-R / SC-119.

---

## Motivação

Após o piloto RouterOS (**0045**), B-038 exige o mesmo rigor de leitura lab para FortiGate-VM
**antes** de escrita F2 (policy). Spec formal fecha a lacuna entre stubs PENDING e rastreabilidade
T13xx, sem inventar estado operacional da appliance.

---

## User stories

### US-F1 — Fronteira appliance vs Linux (P0)

**Como** operador, **quero** docs e evidência que deixem claro que `.86` é FortiOS appliance,
**para** não tentar SSH Ubuntu, cofre local ou Compose na caixa.

**Aceite**:
- `lab_vm=netops-fortigate-lab`; `vm_netops` ∈ {`.82`, `.81`} (D-F-04).  
- Abort se tentativa SSH `ubuntu@`.  
- Cofre/OpenBao **somente** em VM Linux NetOps.

### US-F2 — Validate monitor/status RO (P0)

**Como** engenheiro, **quero** validate com Bearer via secret-bridge e TLS pinado,
**para** provar o alvo lab sem mutar config.

**Aceite**:
- Alias `fortigate-lab-ro` — **sessão bloqueada até o alias existir**.  
- Método preferido: `api_token` (D-F-05).  
- Confirm TLS explícito — sem TOFU; untrusted → abort.  
- `validate_success`; `mutation_observed=não`.

### US-F3 — Discovery sanitizada (P0)

**Como** gestor, **quero** resumo hostname/model/version na evidência,
**para** auditar sem vazar token/serial proibido/dump.

**Aceite**: alinhado ADR-0016 + sanitização `fortios.py`; stub/git sem Bearer/PEM.

### US-F4 — Evidência e cleanup (P0)

**Como** PM, **quero** stub SC-FTG-R e allowlist **PROPOSED** (ou `not_required`),
**para** fechar F1 com trilha sanitizada.

**Aceite**:
- Stub permanece `PENDING_AUTH` até sessão real.  
- Pós-sessão: `b038-f1-forti-YYYYMMDD.md`.  
- `cleanup_confirmed` se allowlist temporária.

---

## Escopo

### Dentro
- Spec/plan/tasks T13xx, contratos (zero permissões novas), checklists, runbook.
- Gate **SC-FTG-R** e estados F1.
- Reuso Inc 2 + worker `fortios.py` (ADR-0016/0019/0020/0021).
- Distinção appliance vs CML controller/nó (0046).
- Paralelismo de **código** com 0046; I/O autenticado **serializado**.

### Fora
- Produção / clientes / equipamento não lab.
- VDOM/policy/licença/inventário inventados sem sessão RO.
- WRITE policy/interface/CMDB (**F2**); SC-119; AWX execute.
- SC-134 / SC-134-R; SC-CML-R.
- Stack NetOps na `.86`; SSH `ubuntu@`.
- Auto-apply allowlist; marcar evidência como `pass` neste W0.

---

## Critérios de sucesso

| ID | Critério |
|----|----------|
| SC-FTG-R-00 | Spec/plan/tasks/contracts/checklists/runbook + PRODUCT-BRIEF formal (este W0) |
| SC-FTG-R | (pós-auth + alias) Validate + discovery RO conforme gates F1; evidência sanitizada; zero mutação |
| SC-FTG-R-ISO | (pós-impl) Isolamento org A/B na fatia |
| SC-FTG-R-SEC | Zero token/PEM/FP completo/IP bancada em git |

**Analogia**: SC-FTG-R espelha SC-134-R (só leitura). **Não** conta 3+1.  
**F2** usará IDs novos — nunca reutilizar SC-FTG-R.

---

## Dependências

| Artefato | Estado |
|----------|--------|
| Inc 2 + worker `fortios.py` | Em `main` |
| ADR-0016 / 0019 / 0020 / 0021 / 0034 / 0036 | Aceitas |
| `f1-lab-readiness-common` | Gates/estados/evidência |
| B-037 plataforma | Feito; **B-037-E3** **PENDING_OFFLINE** (2026-09-21) |
| Alias `fortigate-lab-ro` | **Pendente** — bloqueia sessão RO |
| D-F-02 / D-F-04 / D-F-07 | Auth; host validate; ratificação IDs |
| 0046 CML | Paralelo em código; I/O autenticado serializado |

---

## Decisões (rastreio)

| ID | Assunto | Nota neste W0 |
|----|---------|---------------|
| D-F-01 | Abrir incremento 0047 | **Elevado** por formalização de spec (este pacote) |
| D-F-02 | Auth sessão leitura Forti datada | **Pendente** — bloqueia I/O |
| D-F-04 | Host validate/OpenBao | Aberto — `.82` e/ou `.81`; **nunca** `.86` |
| D-F-05 | Método RO | Preferência: `api_token` |
| D-F-07 | Ratificar IDs SC-*-R | Definidos no pacote comum; ratificação se exigida |
| D-B038-SEQ | I/O autenticado vs CML | **Serializar** sessões; código paralelo OK |
| F2 | Escrita Forti | **Fora** |

---

## Rastreabilidade

- Constitution I, V, VII  
- PRD NetOps MVP · Incremento 2  
- Specs `f1-lab-readiness-common`, `0046-lab-cml-iosxe-leitura`  
- ADRs 0016, 0019, 0020, 0021, 0034, 0036  
- Backlog **B-038** · **B-037-E3** **PENDING_OFFLINE** (2026-09-21)
