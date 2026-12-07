# Relatório consolidado — prep operacional SC-134 + F1 CML/Forti

**Data UTC referência:** 2026-09-18 · **VM:** `lab-a` (10.0.2.82)  
**Branch:** `feature/routeros-vlan-lab` · HEAD base da sessão: `1e65557`  
**Escopo:** documentação, coerência ADR/RBAC, formulários, backlog/roadmap, gates leves.  
**Proibido e não feito:** I/O RB5009, SC-134 escrita, B-037, F1 CML/Forti, allowlist/nftables, AWX, merge/push, commit automático.

**VMs autorizadas nesta prep:** `.82`  
**VMs proibidas:** `.80`, `.81`, `.83`–`.86`

---

## 1. Gates (`.82`)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | OK |
| `pnpm --filter web lint` | OK |
| `pnpm --filter web test:unit` | OK — 80 files / 697 tests |
| `pnpm --filter web test:contract` | OK — 14 files / 316 tests |
| `pnpm --filter web trace:check` | OK — 7 tests |
| `gitleaks dir . --no-banner` | OK — no leaks |

Não executados (proibidos / fora de escopo): `coverage:gate`, E2E/axe, integração Testcontainers, worker gates, Compose, `.80`/`.81`.

---

## 2. Documentação / preparação criada ou ajustada

### Novos

| Artefato | Função |
|----------|--------|
| `docs/runbooks/sc134-formulario-autorizacao-operacional.md` | Formulário final mesa SC-134 |
| `docs/runbooks/f1-formulario-abertura-cml-forti.md` | Formulário final abertura F1 |
| `docs/runbooks/f1-auditoria-humana-cml-forti.md` | Checklist inventário GUI/console RO |
| `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` | Stub PENDING_AUTH SC-CML-R |
| `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md` | Stub PENDING_AUTH SC-FTG-R |
| `docs/reports/2026-09-18-prep-operacional-sc134-f1-consolidado.md` | Este relatório |

### Ajustados

| Artefato | Mudança |
|----------|---------|
| `sc134-autorizacao-datada-TEMPLATE.md` | Link formulário; ack P2; trap allowlist; nota T1265 |
| `checklist-sessao-sc-134.md` | Link formulário operacional |
| `fase-c-escrita.md` | Remove “quatro olhos” → alinhado ADR-0039 |
| `b038-f1-leitura-lab-TEMPLATE.md` | Remove referência órfã D-CML-07 → só D-F-07 |
| `docs/ops/evidence/README.md` | Lista stubs PENDING CML/Forti |
| `docs/backlog.md` | B-043/B-043b; links F1; snapshot prep |
| `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md` | Formulários + B-043 |
| `.gitignore` | `**/.e2e-state.json`, `*.pkcs12` |

---

## 3. Backlog e roadmap atualizado

| Item | Estado |
|------|--------|
| **B-037** | Plano doc-only; **não executar** |
| **B-038** | Espera pós B-037; prep F1 docs pronta |
| **B-043** / **B-043b** | Entraram como **proposta de copy** (P0/P1) — implementação UI strings só com aprovação PM |
| **B-039–B-041** | Permanecem proposta UI/design system |
| **B-042** | Não criado — já coberto por **B-028** |
| Roadmap pós-W4-C | Ordem inalterada: SC-134 → B-037 → F1 → F2 |

---

## 4. Formulário final SC-134

Path canônico: [`docs/runbooks/sc134-formulario-autorizacao-operacional.md`](../runbooks/sc134-formulario-autorizacao-operacional.md)

Cobre: elevações D-C-01/02/07 · janela UTC · operadores/RBAC/`sod_policy` · backup offline · allowlist+trap · ack P2-1…10 · fronteiras WRITE/RO/B-037 · VMs · nota T1265.

Espelho curto: `sc134-autorizacao-datada-TEMPLATE.md`.

---

## 5. Formulário final abertura F1 CML/Forti

Path canônico: [`docs/runbooks/f1-formulario-abertura-cml-forti.md`](../runbooks/f1-formulario-abertura-cml-forti.md)

Cobre: B-037/D-F-11 · D-CML/D-F elevações · janela RO · aliases planejados (sem criar) · allowlist proposta · VMs · invariantes strict/sem execute · aceite F1.

Auditoria humana: `f1-auditoria-humana-cml-forti.md`.

---

## 6. Prontidão SC-134 (síntese)

| Camada | Pronta? |
|--------|---------|
| Docs / runbooks / formulários | Sim (prep) |
| ADR-0039 código | Sim |
| D-C-01 / D-C-02 / D-C-07 | **Não** (B) |
| T1261 | **Não** |
| T1265 código 409 HW | Decisão A / **não implementado** |
| WRITE + live execute | **Não** |

**Lacunas documentadas (não elevadas):** ordem recomendada T1265 **antes** do 1º launch HW; P2-9/10 vs códigos UI T1262; matriz publicada sem menção ADR-0039 (drift docs).

---

## 7. Prontidão F1 (síntese)

| Camada | Pronta? |
|--------|---------|
| Auditoria passiva B-038 | Sim (docs) |
| Formulários + stubs PENDING | Sim |
| Specs `0046`/`0047` | **Não** |
| B-037 | **Não** executado |
| D-F-01/02/03 | **B** |
| Inventário humano licença/VDOM | **Pendente** (checklist pronto) |

---

## 8. Decisões que exigem aprovação do PM

### SC-134

1. Elevar **D-C-01 → A** (auth escrita datada, ≠ SC-134-R)  
2. Elevar **D-C-07 → A** (janela UTC + backup evidenciado + operador(es))  
3. Elevar **D-C-02 → A** (opcional) — allowlist apply + trap; default permanece B  
4. Ordem: implementar **T1265** antes do 1º launch HW? (recomendado)  
5. Autorizar **T1261** / sessão 3+1 após 1–2  

### F1 CML/Forti

6. Executar / autorizar **B-037** (ou pausa formal 0045) — **D-F-11 A** já exige  
7. Elevar **D-CML-01** / **D-F-01** (abrir specs 0046/0047)  
8. Elevar **D-CML-02** / **D-F-02** (sessão RO)  
9. Fechar **D-F-04** / **D-CML-04** (OpenBao/validate: `.82` vs `.81`)  
10. Fechar **D-F-07** (IDs SC-CML-R / SC-FTG-R)  
11. Fechar **D-F-08/09/12** e **D-CML-03** após auditoria humana  
12. **D-B038-SEQ** — ordem CML vs Forti  

### UX

13. Aprovar implementação de copy **B-043** / **B-043b** (sem redesign)  
14. Manter **B-039–B-041** como proposta ou autorizar escopo UI  

### Explicitamente fora desta sessão

Não elevar B→A automaticamente; não criar WRITE; não conectar CML/Forti; não apply firewall; não commit/merge/push.

---

## 9. Segurança documental

- `gitleaks`: limpo  
- Novos formulários/stubs: sem segredos / sem IP de bancada  
- `.gitignore`: reforço `**/.e2e-state.json` + `*.pkcs12`  
- Cursor rules topologia `.85`/`.86`: alinhadas  

---

## 10. Git

Working tree **suja** com artefatos desta prep — **sem commit** (pedido do PM).  
Sugestão de mensagem futura (não executar):

```text
docs(lab): formulários SC-134/F1 e prep operacional consolidada
```
