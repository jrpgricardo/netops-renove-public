# Agente E — revisão de segurança F2 CML IOS-XE (prep + commit `1ed34fa`)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| papel | Agente E (segurança, **somente leitura**) |
| gate | **SC-CML-IOSXE-W** (F2 VLAN nó IOS-XE) |
| escopo revisado | commit `1ed34fa060dddaf88c797e0001cc552dcb6b5849` + working tree docs/scripts F2 |
| alteração código app | **não** (este artefato é evidência apenas) |
| sanitização | sem JWT/senha/PEM/FP completo/IP de bancada em achados |

## Artefatos inspecionados

| Área | Paths |
|------|--------|
| Playbooks AWX HW | `deploy/compose/awx-lab/playbooks/lab_cml_iosxe_vlan.yml`, `rollback_cml_iosxe_vlan.yml`, `inventory/lab.ini`, `CONTENT_HASHES.md` |
| DB | `db/migrations/0051_lab_cml_iosxe_vlan.sql` |
| LAB_CLASSES / OpenAPI | `apps/web/lib/automacao/types.ts`, `specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml`, `sod-policy.ts` |
| Allowlist WRITE | `deploy/host-firewall/sc-cml-iosxe-w-allowlist.sh`, `docs/runbooks/sc-cml-iosxe-w-allowlist-temp.md` |
| Governança | `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md`, `cml-iosxe-write-credential-manual.md`, `docs/reports/2026-09-22-f2-cml-iosxe-vlan-spec.md`, `docs/ops/evidence/f2-cml-iosxe-preflight-20260922.md`, `f2-cml-iosxe-vlan-TEMPLATE.md` |
| Testes prep | `apps/web/tests/unit/automacao-cml-iosxe-vlan-f2.spec.ts` (leitura; gate quebrado) |

**Gitleaks** (arquivos F2 listados, um a um): **0 vazamentos**.

---

## Postura positiva (controles presentes)

| Critério | Evidência |
|----------|-----------|
| Sem IP/host estático no git (playbook/inventário) | `ansible_host: "{{ target }}"`; grupo `[lab_cml_iosxe_vlan]` só host lógico `lab-cml-iosxe` |
| Faixa VLAN lab no YAML | Asserts `3100–3110` + `cml_iosxe_vlan_id_invalido` ida/rollback |
| Anti-simulador HTTP | Recusa `8470`, `sim-iosxe`, `http://` na ida |
| Credencial AWX | `credential_injection` + `no_log: true` nas tasks sensíveis |
| SoD ADR-0039 | `resolverSodPolicy` → `strict` fora de `(routeros, vlan)` + binding `lab_routeros_vlan`; docs/runbooks proíbem `lab_rbac` |
| Allowlist WRITE mecânica | Somente `/32` TCP 22; recusa curinga/CIDR amplo; tags `netops-cml-iosxe-w:*` ≠ RO/SC-134; stdout sanitizado; `NETOPS_CML_IOSXE_W_ALLOWLIST_APPLY=1` |
| Migração 0051 | Só enum `lab_class`; sem segredo, sem GRANT worker |
| RO ≠ WRITE (processo) | Preflight confirma `cml-iosxe-lab-write` **ausente**; runbook manual proíbe reuso RO |

---

## Achados

| ID | Severidade | Tema | Descrição | Recomendação (incremento F2; fora deste review) |
|----|------------|------|-----------|--------------------------------------------------|
| **E-F2-H1** | **alto** | Sessão escrita server-side | `alvoRequerSessaoEscritaSc134()` retorna `false` para `lab_cml_iosxe_vlan`. Checklist F2 exige padrão T1265 **antes** do 1º launch; `execute.ts` só nega HW RouterOS. Binding CML HW **não** exige linha em `automation_sc134_write_session` (ou sucessor F2). | Gate dedicado F2 (tabela/rota/sessão **≠** SC-134) ou estender T1265 com `lab_cml_iosxe_vlan` + inventário `lab-cml-iosxe` fail-closed. |
| **E-F2-H2** | **alto** | Auto-rollback HW | T1283 bloqueia auto-rollback só via `lab_routeros_vlan` HW ou slug RouterOS HW. CML não entra em `isRouterOsVlanHwPlaybookSlug`. Se catálogo registrar `rollback_mode=automatico` nos slugs CML, `tentarRollbackAutomatico` **pode** mutar nó real após `pos_checagem_falhou`. | Registrar slugs `lab-cml-iosxe-vlan*` como HW proibido para `automatico`; exigir `humano` + rollback catalogado 3+1. |
| **E-F2-H3** | **alto** | RO usado como WRITE | Pré-check devolve `device.credential_id` único; `credencial_write_ausente` permanece UI-only (delta 0045). Sem alias WRITE + sem swap controlado, launch mutaria com credencial RO ainda ligada ao device (padrão F1). | Fail-closed no execute/precheck: credencial WRITE distinta (alias/método) + recusa se alias ≠ `cml-iosxe-lab-write` ou se RO ainda for a credencial de launch. |
| **E-F2-H4** | **alto** | Pré-check app faixa/slug | `precheck.ts` valida VLAN só para RouterOS (`validateRouterOsVlanPlanParameters`). Par `(cisco_ios_xe, vlan)` **não** tem assert 3100–3110 nem homologação de slug HW CML no app — depende só do YAML AWX **após** launch autorizado. | Espelhar 0045: validação estrutural + slug homologado CML HW antes do cliente AWX. |
| **E-F2-M1** | médio | Gate qualidade | `pnpm --filter web typecheck` falha: `automacao-cml-iosxe-vlan-f2.spec.ts(55)` — `resolverSodPolicy` chamado com 4 argumentos (esperados 3). Teste SoD F2 **não compila**; não substitui prova de runtime. | Corrigir teste (plan `PlanStructured` real) antes de commit de fechamento F2. |
| **E-F2-M2** | médio | Allowlist dual-VM (doc) | Checklist §5 item 1 cita allowlist WRITE em **`.82` + `.81`**; script/runbook WRITE cobrem **somente egress SSH na `.81`**. Risco operacional de abrir caminho errado ou achar SC-134 dual-VM aplicável ao CML. | Alinhar checklist §5 ao runbook `sc-cml-iosxe-w-allowlist-temp.md` (L1 `.81`; T1282 separado). |
| **E-F2-M3** | médio | Scope / catálogo | Commit `1ed34fa` entrega playbooks+hash+`LAB_CLASSES`+0051, mas **sem** seed `automation_playbook` homologado para slugs CML HW — mitiga launch acidental **hoje**, porém incremento formal (T1374) ainda pendente vs FR desatualizado (§ lacunas). | Homologar catálogo com `lab_only`, hash, `rollback_mode=humano`, alinhamento inventário `lab_cml_iosxe_vlan`. |
| **E-F2-M4** | médio | Scope creep governança | Spec 0046 permanece F1-only; mesmo assim commit altera app/DB/playbooks (prep F2). Coerente com backlog, mas aumenta superfície antes de ADR/catálogo F2 fechados. | PM: incremento formal + ADR-0034 entrada CML HW antes de marcar prep “SAFE”. |
| **E-F2-B1** | baixo | Doc rollback | Checklist §4.3 referencia `rollback_iosxe_vlan.yml` (simulador); artefato HW é `rollback_cml_iosxe_vlan.yml`. | Corrigir referência no checklist. |
| **E-F2-B2** | baixo | Rollback YAML | Rollback não repete assert `'sim-iosxe' not in target` (presente na ida). | Paridade de asserts ida/rollback. |
| **E-F2-B3** | baixo | FR drift | `2026-09-22-f2-cml-iosxe-vlan-spec.md` § lacunas ainda lista playbook HW como ausente; commit já versionou YAML+hashes. | Reconciliar FR na próxima passagem Agent A. |

### Contagens

| Severidade | Qtd |
|------------|-----|
| bloqueador | **0** |
| alto | **4** |
| médio | **4** |
| baixo | **3** |

---

## Verificação por tema (checklist do pedido)

| Tema | Resultado |
|------|-----------|
| Segredos no git (artefatos F2) | **OK** (gitleaks por arquivo) |
| IP bancada / estático | **OK** nos playbooks/inventário/scripts revisados; template/evidência exige `target_em_git_ou_ui=não` |
| Alvo estático | **OK** — runtime `target` only |
| RO como WRITE | **Falha (H3)** — processo documentado; **sem** enforcement app |
| SoD / `lab_rbac` bypass CML | **OK** — `resolverSodPolicy` não concede `lab_rbac` a CML; docs fail-closed |
| Allowlist ampla | **OK** no script W (`/32`, recusas explícitas); runbook proíbe `172.20.85.0/24` como destino de regra |
| Auto-rollback inseguro HW | **Falha (H2)** — guard T1283 não cobre CML |
| Scope creep | **M3/M4** — código prep adiantado vs catálogo/sessão F2 |

---

## Bloqueadores operacionais conhecidos (fora contagem CWE)

| ID | Estado | Impacto |
|----|--------|---------|
| **PENDING_WRITE_CREDENTIAL** | `cml-iosxe-lab-write` ausente em PG (`f2-cml-iosxe-preflight-20260922.md`) | Launch WRITE **não** deve ocorrer |
| **PENDING_AWX_LAB** | AWX `.81` — ping `:18500` falhou; stack não confirmada (`sc-cml-iosxe-w-allowlist-temp.md` §8) | Sem launch HW mesmo com credencial |

Estes itens **não** substituem correção dos achados **altos** de plataforma (H1–H4).

---

## Veredito — Fase 3 live F2

Critério solicitado: **0 bloqueador + 0 alto** para prosseguir live.

```text
FASE_3_LIVE_F2: NÃO PROSSEGUIR
Motivo operacional: PENDING_WRITE_CREDENTIAL + PENDING_AWX_LAB + catálogo DB AWX sem linhas CML HW.
H1–H4: mitigação fail-closed parcial no tip `e3743fb` (sessão obrigatória / auto-rollback HW / faixa+WRITE no precheck);
sessão F2 dedicada (≠ SC-134) e homologação catálogo ainda pendentes.
```

**Prep documental / dry-run** (selftest allowlist, revisão playbooks, migração 0051 em ambiente lab, Agent C credencial): **permitido** sob Autonomia de Laboratório **desde que** sem `apply` allowlist, sem launch AWX, sem I/O mutação no nó — alinhado ao checklist (“prep governança”).

Após incremento formal: fechar sessão F2 dedicada, homologar catálogo (`rollback_mode=humano`), provisionar WRITE, subir AWX `.81`, então re-run Agente E antes de **SC-CML-IOSXE-W** live 3+1.

---

## Adendo — ciclo desbloqueio 2026-09-22 (pós-`703d2e1`)

| Campo | Valor |
|-------|--------|
| tip_revisado | `703d2e1` + patch fail-closed por slug neste ciclo |
| Agente D | releitura + correção **D-F2-A1** |

### Achados atualizados

| ID antigo | Estado |
|-----------|--------|
| E-F2-H1 / D-F2-A1 (deny só por lab_class) | **MITIGADO** — `execute.ts` nega também por `isCmlIosxeVlanHwPlaybookSlug` (unit em `automacao-execute-w7`) |
| E-F2-H2–H4 | permanecem mitigados no tip |
| PENDING_WRITE_CREDENTIAL | **fechado** — alias `cml-iosxe-lab-write` ativa |
| PENDING_AWX_LAB | **fechado** — AWX `.81` healthy |
| Catálogo CML HW | **homologado** no PG lab (hashes pinados · `humano`) |
| 0051 + binding | **aplicados** |

### Veredito atualizado (prep)

```text
SEGURANÇA_PREP: GO (0 bloqueador · 0 alto residual no código revisado)
FASE_3_LIVE_F2: NÃO PROSSEGUIR — PENDING_F2_WRITE_SESSION
  (execute ainda fail-closed até sessão F2 ≠ SC-134; device ainda no alias RO)
```

---

## Rastreabilidade

- Commits: `1ed34fa` (playbooks/lab_class) · `e3743fb` (docs + fail-closed) · `703d2e1` (sshpass) · tip pós-ciclo (slug deny + evidências)
- Preflight: `docs/ops/evidence/f2-cml-iosxe-preflight-20260922.md`
- Gates relacionados: T1265 (sessão HW), T1283 (auto-rollback), ADR-0039 (SoD), D-CML-06 (faixa 3100–3110)
