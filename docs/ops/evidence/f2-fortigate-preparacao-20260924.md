# Prep F2 FortiGate — 2026-09-24

**Gate proposto:** `SC-FTG-W`  
**Ciclo:** abertura/preparação fail-closed — **sem** mutação na appliance  
**Veredito:** **`PENDING_OPERATION_DEFINITION`**  
**Co-pendente:** `PENDING_WRITE_CREDENTIAL` (`fortigate-lab-write` ABSENT)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-24T23:35Z |
| tip_inicial | `56774d2` |
| tip_final | `134f324` |
| f1_gate | `SC-FTG-R` **PASS** (`b038-f1-forti-20260921.md`) |
| f1_device | `fortigate-lab-ro` |
| f1_hi | TLS confirmada |
| f1_discovery | parcial (sem inventar campos) |
| f2_mutacao | **não** |
| f2_sessao | **0** (nenhuma criada) |
| allowlist_live | **não** aplicada |
| operacao_tipada | **Unknown** |
| coverage_80 | PASS · `lib/automacao` ≥90% |
| e2e_81 | `f1-readiness` **3 passed** (axe) após contraste F2 panel |

## Fatos observados

| Item | Estado |
|------|--------|
| F1 RO | validate_success + HI + cleanup allowlist |
| Alias RO | `fortigate-lab-ro` ativa |
| Alias WRITE | **ABSENT** |
| Playbook HW F2 | ausente (sims `lab_fortios_fw_policy` ≠ HW) |
| Sessão F2 Forti | modelo documentado; tabela/API **não** criadas neste ciclo |
| CML / RouterOS / iosxe-ro | **intocados** |

## Entregas deste ciclo

| Artefato | Path |
|----------|------|
| FR | `docs/reports/2026-09-24-f2-fortigate-prep-spec.md` |
| Checklist | `docs/runbooks/sc-ftg-w-f2-prep-checklist.md` |
| Template evidência | `docs/ops/evidence/f2-fortigate-TEMPLATE.md` |
| Fail-closed | `apps/web/lib/automacao/f2-fortios-prep.ts` |
| UX | `apps/web/lib/devices/f2-fortios-readiness.ts` + painel |
| Tasks | `specs/0047-lab-fortios-leitura/tasks.md` Phase 4 (T1400–T1407) |

## Segurança

| Severidade | Achados |
|------------|---------|
| Bloqueador / alto | nenhum neste prep |
| Médio | operação F2 Unknown — bloqueia execução (esperado) |
| Baixo | (1) Alias `cml-iosxe-lab-write` ativa sem device — **retenção**; sem revogação automática. (2) Tasks F1 W1–W3 em 0047 ainda `[ ]` vs evidência PASS (dívida documental F1, fora deste ciclo mutador). |

## Residual CML WRITE (Agente E)

| Campo | Valor |
|-------|--------|
| alias | `cml-iosxe-lab-write` |
| status | ativa |
| device vinculado | **0** |
| decisão | **retenção** / reuso Unknown — **não** revogar automaticamente |
| risco | baixo (sem WRITE persistente em device) |

## Confirmações

- [x] Sem push  
- [x] Sem escrita Forti (policy/NAT/rota/VDOM/objeto)  
- [x] Sem alias WRITE criado com segredo  
- [x] Sem AWX mutador / allowlist live / sessão F2 real  
- [x] Sem tocar CML/RouterOS/produção  
- [x] Sem segredo em evidência/Git  
