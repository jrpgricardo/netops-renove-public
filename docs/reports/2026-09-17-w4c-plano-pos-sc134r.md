# Plano W4-C — escrita limitada RouterOS bridge VLAN (pós SC-134-R)

**Data**: 2026-09-17 (atualizado 2026-09-18) · **Status**: prep W4-C concluída;  
**Emenda 2026-09-18:** Autonomia de Laboratório — SC-134 lab **autorizado** com guardas
(D-C cobertos pela política; T1265 código feito; T1271 YAML pronto).  
**Incremento**: `0045-piloto-lab-routeros-vlan` · Gate escrita: **SC-134** (≠ SC-134-R)  
**Pré-requisito duro**: SC-134-R verde + sessão **escrita** server-side + papéis/janela/backup na evidência

**Runbooks prep:** `docs/runbooks/routeros-credencial-write-manual.md` · `docs/runbooks/checklist-sessao-sc-134.md` ·  
`docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md` · `docs/runbooks/sc134-abortos-p2-checklist.md` ·  
`docs/runbooks/sc134-backup-offline-TEMPLATE.md` · `docs/runbooks/sc134-papeis-nomes-TEMPLATE.md`
**Live precheck:** `POST /v3/routeros/vlan-live-precheck` (claim `device.validate`); gate `NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK=1` + sessão SC-134 (default OFF).  
**Plano Corte C:** `docs/reports/2026-09-18-plano-corte-c-routeros-sc134.md`

---

## 1. Pré-requisitos

| Item | Nota |
|------|------|
| SC-134-R (AC-B01…08) | Evidência sanitizada; retenção RO (D-B-09 **A**) |
| Auth sessão **escrita** | Autonomia de Laboratório + sessão server-side (≠ D-B-01) |
| Credencial write | D-C-04 lab: alias **separado**; offline no box + UI — ver runbook WRITE |
| GETs bridge/port/vlan | **Prep feita**: worker `routeros_vlan_live` + simulador GET bridge/port/resource; sem persistir inventário (D-C-05 **A**) |
| AWX Lab | Playbooks bridge-vlan já no catálogo lab; binding `lab_routeros_vlan` |
| D-7-11 / D-C-02 | Allowlist dual temporária + trap sob Autonomia de Laboratório |

## 2. Sequência operacional proposta

1. **Pré-check web** (ADR-0038): bridge + tagged/untagged + `vlan_id` ∈ 3000–3010 + conflito + host identity + acesso.
2. **Allowlist temporária** (se D-7-11 aprovado): apply → ensaio → **remove** (trap); nunca permanente sem auth.
3. **Quatro olhos** no plano (Corte B).
4. **Launch AWX** playbook ida homologado (hash pinado).
5. **Pós-check** somente leitura (assert VLAN lab).
6. Repetir até **3 idas** verdes (D-7-04).
7. **1 rollback** humano catalogado (playbook rollback / procedimento).
8. Evidência SC-134 sanitizada (IDs plano/execução/status — sem IP/token/dump).

## 3. Não-objetivos W4-C

Produção; DHCP/firewall device além do piloto; LLM; cópia `.env` entre VMs; contar SC-134-R na meta 3+1; remoção de token via API NetOps.

## 4. Riscos e mitigações

| Risco | Mitigação |
|-------|-----------|
| Confundir auth leitura/escrita | Confirmações de sessão distintas |
| Allowlist esquecida | Trap remove; checklist |
| Gap discovery bridge | Tarefa explícita pré-check (D-B-06) |
| Segredo em evidência | Template SC-134 + gitleaks |

## 5. Decisões D-C — **ratificadas** (PM Ricardo, 2026-09-18)

| ID | Tema | Escolha original | Emenda Autonomia de Laboratório (2026-09-18) |
|----|------|------------------|-----------------------------------------------|
| **D-C-01** | Auth sessão **escrita** RB5009 | **B** (adiar) | **Autorizado (lab)** — sessão server-side |
| **D-C-02** | Allowlist/nftables | **A** (dual) | Apply temporário + trap no lab |
| **D-C-03** | VMs da sessão WRITE | **A** | `.82` RO / `.81` AWX (lab) |
| **D-C-04** | Alias WRITE OpenBao | **A** | WRITE ≠ RO; origem `.81` |
| **D-C-05** | GETs bridge/port/vlan | **A** | Transientes worker `.82` |
| **D-C-06** | Playbooks HW vs simulador | **A revisada** | T1271 HW; ≠ `:8490` |
| **D-C-07** | Janela / backup / operadores | **A** | Na evidência (sem form PM repetitivo) |
| **D-C-08** | Critérios de aborto WRITE | **A** | Lista P2 |
| **Gate server-side** | Bloqueio execute HW sem sessão | **A** | **T1265 implementado** (`409`) |

**Runbooks de prep (docs — concluídos nesta trilha):**

- `docs/runbooks/routeros-credencial-write-manual.md` — roteiro alias WRITE offline + cadastro UI
- `docs/runbooks/checklist-sessao-sc-134.md` — checklist operacional 3+1, VMs, abortos, evidência

**Já fechado antes:** D-7-01…12 · D-B-01…10 · modelo bridge-vlan · meta 3+1 · SC-134-R como gate.

## 6. Tasks Phase 6 (0045) — rastreio

Abertas em `specs/0045-piloto-lab-routeros-vlan/tasks.md`: **T1257**, **T1258**, **T1260**,
**T1261**, **T1262**. **T1265** gate server-side — **implementado**.
Fechadas nesta trilha UX/lab: **T1259**, **T1263**, **T1264**.

Playbooks existentes (não recriar neste plano): `lab_routeros_bridge_vlan.yml` /
`rollback_routeros_bridge_vlan.yml`. Adaptação HTTPS/host lab, se material, = D-C-06.

Referências: `plan.md` W4-C · ADR-0037/0038 · `fase-b-leitura-rb5009.md` §12 · runbooks acima ·
`specs/0045-piloto-lab-routeros-vlan/quickstart.md` (P2).
