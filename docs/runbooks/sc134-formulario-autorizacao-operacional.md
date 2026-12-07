# Checklist de guardas — sessão SC-134 (escrita lab)

**Status (2026-09-18):** **Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`),
desde que o alvo seja **RB5009 de laboratório** e os guardas técnicos abaixo estejam verdes.
Não exige assinatura PM repetitiva.

Este documento registra **guardas técnicos** e metadados da sessão (janela, operadores, refs
sanitizadas). **Não** substitui RBAC, auditoria fail-closed, pré/pós-check nem trap de allowlist.

**Arquitetura (imutável nesta sessão):**

| Papel | VM | Função |
|-------|-----|--------|
| Orquestração / leitura | `.82` `lab-a` | web, OpenBao, secret-bridge, **worker** (GET pré/pós-check) |
| Escrita AWX | `.81` `netops-e2e-lab` | AWX Lab — **único** iniciador de HTTPS escrita na RB5009 lab |
| Proibidas | produção, hosts **não** declarados como lab | |

**Antes do 1º launch HW evidenciar:** allowlist temporária **independente** em `.82` **e** `.81`
(`/32` + TCP **443`); callback `.81`→web:`3443` + cleanup; playbook **HW** (novo `content_hash`,
HTTPS 443 + `extra_vars.target`); WRITE ≠ RO; backup offline; janela UTC; `sod_policy`; abortos P2;
sessão T1265 **após** pré-voo.

**Proibido neste arquivo:** senha, token, PEM, dump, **IP/FQDN de bancada**, fingerprint completo.

**Espelho curto:** `sc134-autorizacao-datada-TEMPLATE.md` · Mesa: `checklist-sessao-sc-134.md`  
**Versão:** `2026-09-18-autonomia-lab`

---

## 1. Identificação *(obrigatório)*

| Campo | Valor |
|-------|--------|
| data_utc_sessao | YYYY-MM-DDTHH:MM:SSZ |
| operador_lab | |
| referência_evidencia_sc134r | stub sanitizado (sem IP/segredo) |
| politica | Autonomia de Laboratório (`CLAUDE.md`) |
| formulário_versão | 2026-09-18-autonomia-lab |

## 2. Decisões D-C *(lab — cobertas pela política)*

| Decisão | Estado | Notas |
|---------|--------|--------|
| **D-C-01** | ☑ Autorizado (lab) | Sessão escrita ≠ SC-134-R; sessão server-side |
| **D-C-02** | ☑ Autorizado (lab) | Dual allowlist `.82`+`.81` `/32:443` + trap; callback `.81` |
| **D-C-03** | ☑ Autorizado (lab) | `.82` RO path; `.81` AWX write-only |
| **D-C-04** | ☑ Autorizado (lab) | WRITE ≠ RO; RO retida (D-B-09) |
| **D-C-06** | ☑ Autorizado (lab) | Playbook HW + hash novo; **não** reusar `:8490` |
| **D-C-07** | ☑ Autorizado (lab) | Janela UTC + backup + operador(es) na evidência |

Sem pré-voo técnico verde + sessão T1265 → **não** launch. Guardas técnicos **não** são opcionais.

## 3. Janela UTC *(D-C-07)*

| Campo | Valor |
|-------|--------|
| janela_inicio_utc | YYYY-MM-DDTHH:MM:SSZ |
| janela_fim_utc | YYYY-MM-DDTHH:MM:SSZ |
| ack_fora_da_janela_proibido | ☐ sim |

**Ordem canônica (não inverter):**  
pré-voo técnico (backup → WRITE+origens → playbook HW → allowlists dual+callback) →  
**T1265 sessão API criada e validada** → início efetivo da janela de escrita → 1º launch HW.

## 4. Operadores / RBAC / `sod_policy`

| Campo | Valor |
|-------|--------|
| operador_principal_id | |
| create ☐ · approve ☐ · execute ☐ | |
| aprovador_alternativo_id | se sem approve |
| executor_alternativo_id | se sem execute |
| sod_policy_esperado | ☐ `lab_rbac` (só lab_routeros_vlan+(routeros,vlan)) · ☐ `strict` |
| ack_guardas_tecnicos | ☐ sim |

## 5. Backup offline *(D-C-07)*

| Campo | Valor |
|-------|--------|
| backup_ref_sanitizada | `rb5009-lab-20260919T000417Z` · `docs/ops/evidence/sc134-backup-offline-20260919.md` |
| ack_sem_dump_no_git | ☑ sim |

## 6. Allowlist / playbook / WRITE *(marcar só com evidência)*

| Guarda | OK |
|--------|-----|
| Dual `/32:443` + trap `.82`+`.81` | ☐ |
| Callback `.81`→`:3443` | ☐ |
| Playbook HW homologado (hash ≠ sim) | ☐ |
| WRITE origem só `.81`; RO só `.82` | ☐ |
| Sessão T1265 ativa | ☐ |

## 7. Fora de autonomia

Produção, cliente, Internet pública, prune/`down -v`/reboot, revelação de segredo, merge/push:
**parar e pedir decisão** — fora desta política.
