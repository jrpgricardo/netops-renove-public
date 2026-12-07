# Checklist — SC-CML-R leitura (operador / PM)

**Incremento**: `0046-lab-cml-iosxe-leitura` · **Data**: 2026-09-20  
**Gate**: **SC-CML-R** · **Runbook**: `docs/runbooks/sc-cml-r-leitura.md`  
**Preflight comum**: `docs/runbooks/f1-readiness-checklist-cml-forti.md`  
**Proibido**: anotar JWT, senha, PEM, FP completo, IP de bancada, dump de lab/topologia.

> **SC-CML-R ≠ SC-134 / SC-134-R / SC-119 / SC-FTG-R.** Somente leitura. Não conta 3+1.  
> **Controller ≠ nó IOS-XE.** Não inventar inventário CML. Sessão RO **bloqueada até alias**.

---

## A. Decisões / pré-condições

- [x] D-CML-01 — incremento 0046 formalizado (spec W0 2026-09-20)
- [ ] D-CML-02 — auth sessão **leitura** datada (formulário F1)
- [ ] D-F-07 — ratificação IDs se exigida no formulário
- [ ] Alias RO no cofre (`cml-iosxe-lab-ro` e/ou `cml-controller-ro`)
- [ ] Sem SC-134 WRITE RouterOS ativo; I/O Forti (SC-FTG-R) **não** na mesma sessão

---

## B. Artefatos de planejamento

- [x] `spec.md` / `plan.md` / `tasks.md` / contracts / PRODUCT-BRIEF
- [x] Runbook SC-CML-R + stub `sc-cml-r-leitura-PENDING.md`
- [x] Pacote `f1-lab-readiness-common` (gates / estados / evidência)

---

## C. Pré-voo operacional (sem I/O autenticado até alias)

- [ ] VMs autorizadas vs proibidas declaradas no relatório da sessão
- [ ] Escopo sub-alvo: `controller` \| `iosxe_node` \| `both`
- [ ] Org/ambiente lab; device nó com vendor/platform corretos (se nó no escopo)
- [ ] Allowlist **PROPOSED** ou `not_required` — sem auto-apply
- [ ] Canal de evidência: template `b038-f1-leitura-lab-TEMPLATE.md`

---

## D. Execução de leitura (após alias + D-CML-02)

- [ ] Cadastro + vínculo credencial RO (T1310–T1312)
- [ ] Nó IOS-XE: seguir `docs/runbooks/sc-cml-r-iosxe-node-checklist.md` (pin offline → T1320)
- [ ] Confirm fingerprint (T1320) — nó: **sem** esperar FP no primeiro validate
- [ ] Validate + discovery (T1321–T1323)
- [ ] Evidência datada; stub PENDING atualizado — **só então** avaliar `pass`
- [ ] Cleanup allowlist se aplicável (T1325)

---

## E. Abortar se…

- Dúvida de produção / equipamento não lab
- Fingerprint divergente sem caminho de confirm
- Pedido de start/stop nó, mutação lab, WRITE, SC-119
- Risco de vazar JWT/segredo/IP em git
- Sobreposição com sessão SC-FTG-R autenticada ou SC-134 WRITE

---

**Não marcar SC-CML-R como `pass` neste checklist até evidência sanitizada real.**  
**Não inventar licença, labs, nós ou topologia.**
