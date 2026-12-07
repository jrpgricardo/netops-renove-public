# Implementation Plan: Piloto lab RouterOS VLAN

**Status**: ✅ W0–W4 feitos · ✅ SC-134 3+1 + hardening · ✅ T1260 parser · ✅ B-037 plataforma (WRITE revogada; RO retida; E3 offline **PENDING_OFFLINE** 2026-09-21) · ✅ T1246 fechamento doc 2026-09-20  
**Data**: 2026-09-20 · **Versão**: 1.7  
**Branch**: `feature/routeros-pilot-close`  
**Spec**: `specs/0045-piloto-lab-routeros-vlan/spec.md`  
**Fase B (leitura)**: `specs/0045-piloto-lab-routeros-vlan/fase-b-leitura-rb5009.md`  
**Base**: `v6-awx-lab-execucao-governada`  
**ADRs**: 0028–0036 **aprovados** · **0037** e **0038** **✅ Aprovados** (PM Ricardo, 2026-09-15) · emenda planejamento Fase B em ADR-0037 = **✅ APROVADA** (PM Ricardo, 2026-09-17)  
**D-7-01…12**: **✅ Aprovadas** (PM Ricardo, 2026-09-15) · **D-B-01…10**: **✅ Aprovadas** (PM Ricardo, 2026-09-17)

> W0–W3 (planejamento + modelo + catálogo AWX lab + matching determinístico) **concluídos**.  
> W4-A (E2E simulador / SC-133 / T1240) **concluído**.  
> W4-B (leitura RB5009 / SC-134-R): planejamento **aprovado**; implementação **READ only**
> autorizada em `lab-a` (D-B-01 **A** / D-B-04 **A**). D-B-06 **B** diferiu GETs
> bridge/port/vlan ao W4-C. D-B-09 **A** retém credencial RO até o fim do piloto.  
> W4-C (escrita HW / SC-134 / T1241+) **feito no lab** (3+1 + T1280–T1288).  
> T1260 parser discovery **feito** (2026-09-20). B-037/T1289 **plataforma feito**
> (WRITE revogada; RO cadastro retida; E3 offline WRITE **PENDING_OFFLINE** 2026-09-21).  
> T1246 fechamento documental **feito**. F1 CML/Forti: só readiness docs.  
> Firewall (D-7-11) permanece fora até autorização nomeada.

---

## Summary

Estender o piloto de escrita governada com `(routeros, vlan)` e alvo de **bancada lab**
(RB5009), reusando orquestração Corte B + AWX Lab: catálogo tipado, binding,
pré-check reforçado, launch, pós-check read-only, rollback catalogado, limites
deny-by-default, quatro olhos, auditoria fail-closed, OpenBao.

Antes da escrita, a **Fase B** prova o hardware só em leitura (cadastro, validate,
fingerprint, discovery, evidência SC-134-R), reusando Inc 2 (`device.validate`,
`host_identity.confirm`, GET `/rest/system/resource`).

Não reabre o desenho do motor AWX; não inclui produção.

---

## Pacotes (após decisões PM)

| Pacote | Foco | Pré-requisito | Status |
|--------|------|---------------|--------|
| **W0-RosVlan** | Planejamento (spec/ADR/contratos/tasks) | — | **✅ Feito** (2026-09-15) |
| **W1-RosVlan** | Migração CHECK + tipos + limites + lab_class; pré-check estrutural (sem I/O RB5009); seletor playbooks homologados; testes unidade | D-7-* ✅ | **✅ Feito (código)** (2026-09-15) |
| **W2-RosVlan** | Playbooks bridge-vlan + hashes + inventário lógico + homologação + `rollback_playbook_id` | W1 + AWX lab | **✅ Feito (código)** (2026-09-15) |
| **W3-RosVlan** | Matching determinístico + auditoria códigos + UX preview params | W1 + W2 | **✅ Feito (código)** (2026-09-15) |
| **W4-A-RosVlan** | E2E simulador (opcional SC-133 / T1240) | W2–W3 | **✅ Feito** (2026-09-17) |
| **W4-B-RosVlan** | Fase B leitura RB5009 (SC-134-R): cadastro + validate + fingerprint + discovery + evidência | W4-A + D-B-* + auth leitura | **✅ Planejamento aprovado**; **impl. READ** em `lab-a` |
| **W4-C-RosVlan** | Piloto escrita HW (SC-134: 3 idas + 1 rollback) + hardening T1280–T1288 + B-037/T1260/T1246 | SC-134-R + auth escrita | **✅ Feito (lab)** 2026-09-20; E3 offline WRITE **PENDING_OFFLINE** |

Sufixo **-RosVlan**. Não confundir com W*-AwxReal / W*-CorteB.

---

## Ordem técnica sugerida

1. Emendar modelo: `PILOT_VENDOR_CLASSES`, CHECKs SQL, `LAB_CLASSES`, trigger playbook.
2. Seed/docs de catálogo (schema parâmetros) — sem IPs.
3. Especificar playbooks ida/rollback (conteúdo em W2).
4. Pré-check web: bridge + tagged/untagged + vlan_id ∈ 3000–3010 + conflito + acesso + host identity.
5. UX: seletor de playbooks homologados (D-7-08).
6. Piloto: simulador opcional (W4-A) → **leitura RB5009 (W4-B / SC-134-R)** → escrita com confirmação explícita (W4-C / meta 3+1).

Detalhe W4-B: `fase-b-leitura-rb5009.md`.

---

## Pré-requisito operacional (ambiente demo)

Independente deste incremento de produto, o ambiente que vai receber o piloto precisa:
- migrações **0043+** aplicadas;
- AWX lab no ar (`docker-compose.awx-lab.yml`) — necessário para W4-C; W4-B reusa validate de devices;
- janela, backup evidence, limites, binding (W4-C);
- credencial RO no OpenBao e auth de sessão leitura (W4-B).

Isso é **runbook de implantação**, não feature nova — mas bloqueia SC-134-R / SC-134.

---

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Misturar risco AWX + hardware (ADR-0036) | D-7-01 B + faixa VLAN lab (D-7-10) + rollback humano; gate SC-134-R antes de escrita |
| Confundir auth leitura com escrita | D-B-01; confirmações de sessão distintas |
| Pré-check só no Ansible | D-7-09 B: web fail-closed antes do launch |
| Segredo/IP no git | Constitution I; evidência sanitizada; inventory lógico |
| Escopo creep (firewall, DHCP…) | Fora; backlog matriz vendors; D-7-11 / D-B-05 |
| Gap GET bridge/port/vlan no worker | **D-B-06 B** / T1254 — diferido ao pré-check de escrita (W4-C); sem GETs bridge na Fase B |

---

## O que este plano **não** faz (neste fechamento de planejamento W4-B)

- Escrita AWX / T1241; apply firewall; allowlist host em runtime; GETs bridge/port/vlan (D-B-06 **B**).
- Commit/merge/push (somente se o PM pedir depois).
- I/O HW sem auth de sessão **leitura** nomeada (D-B-01), mesmo com planejamento aprovado.
