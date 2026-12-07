# Plan — 0046 · CML / IOS-XE leitura (F1)

**Gate**: **SC-CML-R** · **Status**: especificação formal (W0)  
**Código**: pode avançar em paralelo com **0047** (fatia Inc 2 / worker iosxe)  
**I/O autenticado**: **serializado** vs SC-FTG-R / SC-134 WRITE · **bloqueado até alias RO**  
**F2 write**: **fora**

---

## Fase 0 — Especificação (este pacote) — W0

- [x] PRODUCT-BRIEF / spec / plan / tasks T13xx / contracts / checklists  
- [x] Runbook `docs/runbooks/sc-cml-r-leitura.md`  
- [x] Pacote comum `f1-lab-readiness-common` referenciado  
- [x] Design técnico nó IOS-XE (2026-09-21): [`docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`](../../docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md) — reuso `iosxe.py`, inventário dinâmico RO, F2 fora  
- [ ] D-CML-02 auth leitura datada (formulário F1) — **bloqueia I/O**  
- [ ] D-F-07 ratificação PM se exigida no formulário  
- [ ] Checklist operacional [`f1-readiness-checklist-cml-forti.md`](../../docs/runbooks/f1-readiness-checklist-cml-forti.md) marcado na sessão real

## Fase 1 — Cadastro e credencial RO

- [ ] `credential_pending` → alias RO (`cml-controller-ro` e/ou `cml-iosxe-lab-ro` conforme escopo)  
- [ ] `destination_pending` → device nó IOS-XE (org/ambiente/tenant dest) quando nó no escopo  
- [ ] Allowlist host: **PROPOSED** only — sem auto-apply  
- [ ] Tags / `cml_sub_alvo` coerentes (controller ≠ nó)  
- [ ] Inventário dinâmico RO (metadados controller → cadastro `ios-xe`) — **sem** AWX HW; ver design §5 — **bloqueado: alias/auth**

## Fase 2 — Identidade e validate

- [ ] `host_identity_pending` → confirm explícito (SSH nó; TLS se aplicável controller)  
- [ ] Validate → `validate_success`  
- [ ] Abortar se fingerprint divergente / TOFU / overlap WRITE

## Fase 3 — Discovery e evidência

- [ ] Discovery sanitizada; `discovery_partial` só com nota explícita  
- [ ] Stub PENDING → arquivo datado `b038-f1-cml-YYYYMMDD.md` (**não** marcar pass neste W0)  
- [ ] `cleanup_confirmed` se allowlist temporária  
- [ ] `mutation_observed=não`

## Fase 4 — Gates de engenharia (código — paralelo permitido)

- Fatia Inc 2 / `iosxe` em `.82`; integração/coverage `.80` **serializado** vs `.81`  
- F1 **não** exige SC-119  
- Isolamento org A/B na fatia alterada  
- **Não** inventar estado lab (licença/topologia) nos testes de unidade

---

## Sequência com 0047 / F2

```text
Código 0046 ∥ 0047 (paralelo OK)
  → I/O autenticado: uma sessão por gate_id (serializar SC-CML-R vs SC-FTG-R)
  → F2 write: incremento futuro (fora)
  → B-037-E3: **PENDING_OFFLINE** (2026-09-21; `pass` indevido retratado)
```

---

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Confundir controller com device VLAN / nó | US-C1 + `cml_sub_alvo` + runbook |
| Confundir com Forti appliance / SC-FTG-R | Spec § visão + backlog B-038 |
| Overlap SC-134 WRITE RouterOS | Serializar; B-037 plataforma feito |
| JWT CML em evidência | Modelo sanitizado · proibições no stub |
| Declarar pass sem alias/sessão | Evidência permanece `PENDING_AUTH` |
| Inventar inventário CML | Proibido até auth autenticado |
| JWT controller como auth do nó / `api_token` em iosxe | Alias distinto + `method_incompatible` (design §4/§6) |
| Reusar `lab_iosxe_vlan` / simulador HTTP como SC-CML-R | Explicitamente fora (design §8); F2 / ADR-0034 ≠ F1 |
| Controller validate = nó validate | Sequência design §3; inventário RO ≠ SSH pin |

**Detalhe**: `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` §10.
