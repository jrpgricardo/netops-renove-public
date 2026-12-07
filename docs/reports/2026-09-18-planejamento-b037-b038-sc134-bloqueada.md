# Planejamento — B-037 (encerramento RouterOS) e B-038 (CML/Forti)

**Data**: 2026-09-18 · **Tipo**: só planejamento · **Não iniciar** código, CML, FortiGate, revoke ou cleanup real  
**SC-134 escrita**: permanece **bloqueada** (D-C-01/02/07 **B**)

---

## Ordem de execução (documental)

```text
1. Manter SC-134 bloqueada OU concluir SC-134 (3+1) OU abortar piloto com registro
2. B-037 — encerramento 0045 (auth PM distinta)
3. B-038 — CML (.85) e/ou FortiGate-VM appliance (.86) — D-F-01 ainda B; D-F-11 A
```

---

## B-037 — Encerramento piloto RouterOS (0045)

| Item | Conteúdo |
|------|----------|
| Plano | `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md` |
| Entrada | SC-134 **pass** **ou** aborto/pausa documentado pelo PM |
| Saída | Aliases RO/WRITE revogados; trap allowlist; SOP offline usuários REST (D-B-10); evidências; decisão promover vs arquivar |
| Riscos | Revogar RO cedo (viola D-B-09); esquecer trap; misturar auth de escrita com auth de encerramento |
| **Não fazer agora** | Revoke, nftables, I/O box, commit de dumps |

**Critérios de saída (checklist resumido)**

- [ ] Auth de encerramento datada (≠ D-C-01).  
- [ ] Trap allowlist se houve apply.  
- [ ] Revoke OpenBao RO + WRITE (se existir).  
- [ ] Remoção offline usuários REST no box.  
- [ ] Evidências sanitizadas + backlog atualizado.

---

## B-038 — Pilotos CML / FortiGate

| Item | Conteúdo |
|------|----------|
| Planos | `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md` · Forti `…-plano-integracao-fortios-lab-86.md` |
| Dependência | **B-037** (D-F-11 **A**) |
| Forti `.86` | Appliance FortiOS (**não** Linux); D-F-01 **B**, D-F-02 **B**, D-F-03 **B** |
| Riscos | Abrir Forti/CML em paralelo com RouterOS WRITE; SSH Linux a `.86` (inválido); copiar `.env` |
| **Não fazer agora** | Incremento Forti; sessão RO Forti; allowlist apply; I/O FortiGate; CML |

**Critérios de entrada futuros**: D-F-01 **A** + B-037 fechado + D-F-08/09 (licença/isolamento).

---

## Relação com SC-134 bloqueada

Enquanto D-C-01/07 = **B**, o caminho feliz é: docs/prep → (futuro) SC-134 → B-037 → B-038.  
Caminho de aborto: PM registra cancelamento do piloto → B-037 cleanup **sem** 3+1 → depois B-038.
