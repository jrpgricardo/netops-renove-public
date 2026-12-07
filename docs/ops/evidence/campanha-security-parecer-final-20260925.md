# Parecer final de segurança — Campanha F1/F2 (Agente H)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| papel | Agente H (final security review, read-only) |
| tip_revisado | `53d7036` (`main`, pós-merges da campanha) |
| intervalo | `1184a6c..HEAD` |
| escopo | revisão de código + gitleaks + higiene de evidência — **sem** kv get, **sem** secret-bridge, **sem** mutação appliance, **sem** push |
| artefato_unico_escrito | este ficheiro |

## Veredito

```text
PARECER_FINAL_CAMPANHA: GO (merge local — já integrado em main @ 53d7036)
bloqueador=0 alto=0 medio=2 (residuais, não bloqueiam merge) baixo=2 info=1
GO_REAL_SESSION: NÃO
  fatos operacionais: PENDING_RO_CREDENTIAL_RESEED + PENDING_SOD_EXECUTOR
```

**GO** para o merge local da campanha (já em `main`).  
**NO-GO** para sessão live SC-FTG-W / `GO_REAL_SESSION` enquanto os fatos operacionais abaixo persistirem.

---

## Commits inspecionados (`1184a6c..HEAD`)

| Tip | Resumo |
|-----|--------|
| `53d7036` | tipagem/lint testes SC-FTG-W |
| `9e6de97` / `cea32a0` | copy readiness F1/F2 sem vazamento |
| `091ba6b` / `2bd225d` | hardening residual sim + session-guards / cleanup / VDOM N/A |
| `db40b62` / `d6d2597` | negativos bypass + parecer código (Agente C) |
| `2173d62` / `dc227b9` | hashes Forti + fronteiras F2 CML |
| `4e9ad4e` / `492a4bf` | SDD/tasks reconciliados |
| `a5c570d` / `3399bb6` | release readiness / pendências externas |
| `29b2c62` | rebuild AWX hashes Address Object |

## Artefatos F2 fail-closed revalidados

| Área | Path | Postura |
|------|------|---------|
| Live prereqs / FSM | `f2-fortios-live-prerequisites.ts` | fail-closed; novos códigos `PRECHECK_RO_VAULT_UNAVAILABLE`, `PRECHECK_SESSION_EXPIRED`, `PRECHECK_PLAYBOOK_HASH_DIVERGE` |
| Session guards | `f2-fortios-session-guards.ts` | puro; sem vault read; hash/formato inválido → diverge |
| Cleanup | `f2-fortios-cleanup-precheck.ts` | residual ≠ 0 → `CLEANUP_INCOMPLETE` (+ interrupt) |
| Address / VDOM | `f2-fortios-address-precheck.ts` | prefixo `netops-lab-`; policy/NAT/VDOM recusados; VDOM só N/A |
| Sessão WRITE | `f2-fortios-write-session.ts` | tabela distinta; alias WRITE metadata; audit allowlist; sem kv get / bind device |
| Prep | `f2-fortios-prep.ts` | `mutacaoPermitida: false`; nunca emite `READY_FOR_EXECUTION` sozinho |
| UX copy | `f2-fortios-readiness.ts` + `lab-readiness-campaign-copy.ts` | códigos factuais; sem token/FP completo |
| Negativos | `f2-fortios-security-negatives.spec.ts` (+ session/cleanup) | bypass matrix coberta |
| Audit redact | `lib/audit/redact.ts` | só metadados de sessão |

**Regressão fail-closed:** não encontrada. A campanha **endureceu** (guards, cleanup, hashes, negativos), não afrouxou.

---

## Fatos operacionais (não são bugs de código)

Preservar como fatos até remediação humana (UI/cofre / formulário SoD) — **nunca** via chat/Git:

| Código | Natureza |
|--------|----------|
| **PENDING_RO_CREDENTIAL_RESEED** | metadata RO pode estar ativa; cofre operacional 404 (pré-voo) |
| **PENDING_SOD_EXECUTOR** | SoD `strict` — falta 3º executor ≠ solicitante/aprovador |

`DEV_READY` / simulador / hashes verdes **não** autorizam `GO_REAL_SESSION`.

---

## Achados por severidade

### Bloqueador / Alto

Nenhum.

### Médio (residuais — herdados Agente C; não bloqueiam merge local)

| ID | Tema | Descrição | Ação sugerida (pré-live) |
|----|------|-----------|---------------------------|
| **H-F2-M1** | Bind WRITE | Sem `f2-fortios-write-binding.ts` com trap/finally (paridade CML). Sessão não faz `UPDATE device`; risco se bind WRITE manual na UI persistir. | Helper temporário bind/restore + audit, ou abort se WRITE bound fora de sessão |
| **H-F2-M2** | Live wiring | `avaliarPreRequisitosLiveF2Fortios` é puro (flags do caller). UX otimista não muta appliance sozinha, mas não substitui pré-voo server-side. | Manter GO live só após pré-voo operacional; opcionalmente persistir veredito antes de criar sessão |

### Baixo

| ID | Tema | Descrição |
|----|------|-----------|
| **H-F2-L1** | DomainError map | `precheckToDomainError` vs create sessão: assimetria de status para `f2_fortios_write_ausente` (já notado Agente C) |
| **H-F2-L2** | FSM cleanup | `EXECUTING→PASS` sem imponer cleanup allowlist/nft na FSM (helper de cleanup existe; trap continua operacional) |

### Informativo (higiene evidência)

| ID | Tema | Descrição |
|----|------|-----------|
| **H-F2-I1** | IP de lab em stub | `f2-fortigate-write-alias-preflight-20260925.md` cita `10.0.2.82` (hostname já identifica). Não é valor de segredo; preferível sanitizar em follow-up do Integrator |

### Contagens

| Severidade | Qtd |
|------------|-----|
| bloqueador | **0** |
| alto | **0** |
| médio | **2** |
| baixo | **2** |
| info | **1** |

---

## Gitleaks

| Alvo | Resultado | Exit |
|------|-----------|------|
| `apps/web/lib/automacao` | **no leaks found** | 0 |
| `docs/ops/evidence` | **no leaks found** | 0 |

**Nota:** `secrets/lab-ro/*.jwt` (CML lab-ro) — JWT pré-existente fora do escopo desta varredura; **ignorado** conforme brief. Não há JWT/PEM/Bearer/password em markdown de evidência da campanha F2 inspecionado.

Varredura complementar (padrões JWT/PEM/Bearer/password=) em `docs/ops/evidence/*20260925*`: **sem valores de segredo**. Códigos `PENDING_*` presentes apenas como fatos operacionais.

---

## Confirmações

- [x] Sem alteração de código de produto nem appliance nesta revisão  
- [x] Sem kv get / secret-bridge / revelação de segredo  
- [x] Sem push / merge remoto  
- [x] Fatos `PENDING_RO_CREDENTIAL_RESEED` / `PENDING_SOD_EXECUTOR` preservados  
- [x] GO merge local; NO-GO sessão live  

## Correções objetivas exigidas para GO merge?

**Nenhuma.** Residuais M1/M2/L* são pré-requisitos de endurecimento **antes de live**, não condições de reverter o merge local já em `main`.
