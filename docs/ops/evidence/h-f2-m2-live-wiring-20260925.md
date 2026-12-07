# H-F2-M2 — Live wiring factual no create de sessão F2 FortiOS

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| tarefa | **H-F2-M2** (C-F2-M2 do parecer Agente C) |
| VM | `lab-a` `.82` |
| tip_partida | `ab39058` (H-F2-L1 DONE; B-045b DEFERRED_ROI) |
| tip_entrega | `103ccf8` |
| veredito | **DONE** (wiring factual server-side; GO live continua EXTERNAL) |
| sanitização | sem senha/token/JWT/PEM/FP TLS completo/IP de bancada/dump |

## Problema (parecer C-F2-M2)

`avaliarPreRequisitosLiveF2Fortios` é puro (booleanos do caller). UX otimista não muta appliance, mas **create de sessão** não deve confiar só em flags de UI.

## Decisão

Revalidar no caminho server-side de `criarSessaoEscritaF2Fortios` **só** pré-conds factuais já disponíveis em PG/código, **sem** cofre / secret-bridge / I/O `.86`:

| Check | Fonte | Código fail-closed |
|-------|-------|--------------------|
| `device_id` UUID | código | `requisicao_malformada` (400) |
| binding `lab_fortios_address_object` | PG | `alvo_nao_laboratorio` (409) |
| alias WRITE ativo + distinto de RO | PG metadata | `f2_fortios_write_ausente` (409) |
| HW slug homologado (código) | `ehPlaybookHwF2FortiosHomologado` | `PENDING_HW_HOMOLOGATION` |
| HW linhas PG homologadas | `automation_playbook` | `PENDING_HW_HOMOLOGATION` |
| content_hash PG ≡ tip pin | pins CONTENT_HASHES | `PRECHECK_PLAYBOOK_HASH_DIVERGE` |
| `claim_go_real_session` / UX GO | flags opcionais | `f2_fortios_go_implicito_proibido` |

**Nunca** `GO_REAL_SESSION` a partir do create: snapshot de auditoria grava `preflight_go_real_session: false`.

### EXTERNAL intactos (não desbloqueados)

- `PENDING_RO_CREDENTIAL_RESEED`
- `PENDING_SOD_EXECUTOR`
- janela humana
- **T1422** republicar PG (`80c43bfa…` → tip `75990095…`)

Nota: com PG lab ainda em hash legado, create falha fail-closed com `PRECHECK_PLAYBOOK_HASH_DIVERGE` até T1422 — comportamento intencional (não fingir alinhamento).

## Mudanças

| Artefato | Alteração |
|----------|-----------|
| `apps/web/lib/automacao/f2-fortios-create-preflight.ts` | **novo** — avaliação factual + rejeição de flags otimistas/GO |
| `apps/web/lib/automacao/f2-fortios-write-session.ts` | create chama assert pré-voo; audit com snapshot sanitizado |
| `apps/web/lib/audit/redact.ts` | allowlist `preflight_*` |
| `apps/web/lib/automacao/precheck.ts` | mapa DomainError H-F2-M2 |
| `apps/web/lib/automacao/erros-ui.ts` | copy sanitizada dos códigos |
| testes unit + security-negatives | UUID / hash diverge / HW ausente / GO implícito / flags inconsistentes |

## Gates (fatia · `.82`)

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | PASS |
| `pnpm --filter web lint` | PASS |
| vitest fatia (write-session + security-negatives + live-prerequisites + precheck-lab) | **72 pass** |
| `gitleaks dir apps/web/lib/automacao` (+ arquivos tocados) | **no leaks found** |
| push | **não executado** |
| I/O `.86` / kv get / secret-bridge | **zero** |

## Confirmações

- [x] Sem push  
- [x] Sem `.86` / mutação EXTERNAL live  
- [x] Sem segredo versionado  
- [x] EXTERNAL da fila contínua preservado  
- [x] Create ≠ GO_REAL_SESSION  
