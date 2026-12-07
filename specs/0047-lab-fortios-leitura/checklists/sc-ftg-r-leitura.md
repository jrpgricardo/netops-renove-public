# Checklist — SC-FTG-R leitura (operador / PM)

**Incremento**: `0047-lab-fortios-leitura` · **Data**: 2026-09-20  
**Gate**: **SC-FTG-R** · **Runbook**: `docs/runbooks/sc-ftg-r-leitura.md`  
**Preflight comum**: `docs/runbooks/f1-readiness-checklist-cml-forti.md`  
**Proibido**: anotar API token, senha admin, PEM, FP completo, serial completo se política omitir, IP bancada, dump config.

> **SC-FTG-R ≠ SC-134 / SC-134-R / SC-119 / SC-CML-R.** Somente leitura. Não conta 3+1.  
> **Appliance ≠ Linux NetOps.** Sessão RO **bloqueada até alias**. Não inventar VDOM/inventário.

---

## A. Decisões / pré-condições

- [x] D-F-01 — incremento 0047 formalizado (spec W0 2026-09-20)
- [ ] D-F-02 — auth sessão **leitura** datada (formulário F1)
- [ ] D-F-04 — vm_netops (`.82` e/ou `.81`) — nunca `.86`
- [ ] D-F-07 — ratificação IDs se exigida no formulário
- [ ] Alias RO `fortigate-lab-ro` no cofre
- [ ] Sem SC-134 WRITE ativo; I/O CML (SC-CML-R) **não** na mesma sessão

---

## B. Artefatos de planejamento

- [x] `spec.md` / `plan.md` / `tasks.md` / contracts / PRODUCT-BRIEF
- [x] Runbook SC-FTG-R + stub `sc-ftg-r-leitura-PENDING.md`
- [x] Pacote `f1-lab-readiness-common`

---

## C. Pré-voo operacional

- [ ] VMs autorizadas vs proibidas declaradas
- [ ] Device `fortinet`/`fortios`; org/ambiente lab
- [ ] Cofre só em Linux NetOps
- [ ] Allowlist **PROPOSED** ou `not_required`
- [ ] Canal evidência: template `b038-f1-leitura-lab-TEMPLATE.md`

---

## D. Execução de leitura (após alias + D-F-02)

- [ ] Cadastro + vínculo `api_token` RO (T1340–T1341)
- [ ] Confirm fingerprint TLS (T1350)
- [ ] Validate monitor/status + discovery (T1351–T1352)
- [ ] Evidência datada; stub PENDING atualizado — **só então** avaliar `pass`
- [ ] Cleanup allowlist se aplicável (T1354)

---

## E. Abortar se…

- Dúvida de produção
- Fingerprint divergente / TOFU
- Pedido WRITE policy / SC-119 / SSH `ubuntu@`
- Token no git/chat
- Sobreposição com sessão SC-CML-R autenticada ou SC-134 WRITE

---

**Não marcar SC-FTG-R como `pass` até evidência sanitizada real.**  
**Não inventar VDOM, policy ou licença.**
