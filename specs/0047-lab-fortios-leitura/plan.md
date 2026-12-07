# Plan — 0047 · FortiOS leitura (F1)

**Gate**: **SC-FTG-R** · **Status**: especificação formal (W0)  
**Código**: pode avançar em paralelo com **0046** (fatia Inc 2 / worker fortios)  
**I/O autenticado**: **serializado** vs SC-CML-R / SC-134 WRITE · **bloqueado até alias RO**  
**F2 write**: **fora**

---

## Fase 0 — Especificação (este pacote) — W0

- [x] PRODUCT-BRIEF / spec / plan / tasks T13xx / contracts / checklists  
- [x] Runbook `docs/runbooks/sc-ftg-r-leitura.md`  
- [x] Pacote comum `f1-lab-readiness-common` referenciado  
- [ ] D-F-02 auth leitura datada — **bloqueia I/O**  
- [ ] D-F-04 host validate (`.82` vs `.81`) — decidir antes da sessão  
- [ ] D-F-07 ratificação PM se exigida  
- [ ] Checklist F1 marcado na sessão real

## Fase 1 — Cadastro RO

- [ ] Device Forti cadastrado (`fortinet`/`fortios`)  
- [ ] `fortigate-lab-ro` — `api_token` RO (**credential_pending** até cofre)  
- [ ] Allowlist **PROPOSED** — nunca auto-aplicada  
- [ ] Confirmar fronteira: cofre só em Linux NetOps; **nunca** na `.86`

## Fase 2 — Validate

- [ ] TLS pin → **host_identity_pending** resolvido  
- [ ] `validate_success` via monitor/status  
- [ ] Abortar se untrusted / TOFU / SSH `ubuntu@`

## Fase 3 — Discovery + cleanup

- [ ] Discovery sanitizada  
- [ ] Evidência `b038-f1-forti-YYYYMMDD.md` (**não** marcar pass neste W0)  
- [ ] **cleanup_confirmed** se allowlist temporária  
- [ ] `mutation_observed=não`

## Fase 4 — Engenharia (código — paralelo permitido)

- Testes isolamento org/ambiente; gates `.80`/`.81` conforme fatia  
- F1 **não** exige SC-119  
- **Não** inventar VDOM/policy nos testes unitários como “estado lab”

---

## Sequência com 0046 / F2

```text
Código 0046 ∥ 0047 (paralelo OK)
  → I/O autenticado: uma sessão por gate_id (serializar SC-FTG-R vs SC-CML-R)
  → F2 write: incremento futuro (fora)
  → B-037-E3: **PENDING_OFFLINE** (2026-09-21; `pass` indevido retratado)
```

---

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Tratar `.86` como Ubuntu | Runbook + US-F1 + abort SSH `ubuntu@` |
| Token em log/evidência | Modelo sanitizado · ADR-0016 |
| Paralelo I/O com CML | Uma sessão autenticada por vez |
| Declarar pass sem alias | Stub `PENDING_AUTH` |
| Inventar VDOM/inventário | Proibido até auth |
