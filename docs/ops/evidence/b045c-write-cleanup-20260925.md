# Evidência — B-045c sessão/rollback/cleanup WRITE (2026-09-25)

| Campo | Valor |
|-------|-------|
| Host | `lab-a` (`.82`) |
| Tip pesquisa | `70b6b6e` |
| Commit EXTRACT | `e1798b0` |
| Escopo | Inventário WRITE + EXTRACT mínimo testável — **sem** validate RO worker, **sem** `.86`, **sem** push |
| Paths evitados | `f2-fortios-live-prerequisites.ts` (WIP H-F2-L2), `apps/worker/**` |

## Veredito: **EXTRACT_MINIMAL** (+ residual **DEFERRED_SCOPE**)

Extraiu avaliador de snapshot de cleanup + inventário de tags cross-vendor + shape de linha de sessão.  
**Não** unificou CRUD de sessão, bind WRITE, guards Forti-específicos, playbooks AWX nem trap nft real.

## Inventário factual

| Trilho | Sessão | Bind WRITE | Cleanup puro | Guards / notas |
|--------|--------|------------|--------------|----------------|
| SC-134 | `sc134-write-session.ts` · tabela `automation_sc134_write_session` | (egress/scripts host; sem módulo bind TS paridade F2) | tags `netops-sc134-w/cbx/awx` (runbooks) | baseline T1285; DomainError `sessao_escrita_nao_autorizada` |
| F2 CML | `f2-cml-iosxe-write-session.ts` · `automation_f2_cml_iosxe_write_session` | `f2-cml-iosxe-write-binding.ts` (trap/finally) | tags `netops-cml-iosxe-w` (runbooks); **sem** avaliador TS pré-B-045c | slug HW + lab_class; `f2_cml_iosxe_sessao_obrigatoria` |
| F2 Forti | `f2-fortios-write-session.ts` · `automation_f2_fortios_write_session` | `f2-fortios-write-binding.ts` (paridade CML) | `f2-fortios-cleanup-precheck.ts` (único avaliador pré-extract) | `f2-fortios-session-guards.ts`; H-F2-M2 create preflight; **≠** GO live |

Shape de linha de sessão: **idêntico** nos três módulos (status `ativa`/`revogada`, janela, `device_id`, audit revoke).  
Tabelas e DomainError **permanecem distintos** (ADR / fail-closed por trilho).

## EXTRACT_MINIMAL (feito)

| Artefato | Papel |
|----------|-------|
| `lib/automacao/write-cleanup-snapshot.ts` | `avaliarWriteCleanupSnapshot` + códigos `CLEANUP_*` + prefixos SC-134 / CML / Forti |
| `lib/automacao/write-session-shape.ts` | `AutomationWriteSession` + `AutomationLabBinding` |
| `f2-fortios-cleanup-precheck.ts` | thin alias → avaliador compartilhado (API Forti estável) |
| Aliases type nos 3 `*-write-session.ts` | `Sc134WriteSession` / `F2CmlIosxeWriteSession` / `F2FortiosWriteSession` ≡ shape |
| Unit | `write-cleanup-snapshot.spec.ts` · `write-session-shape.spec.ts` · Forti cleanup + 3 sessões |

## DEFERRED_SCOPE (residual EXTERNAL)

Critérios para reabrir (não fingir DONE de produto):

1. **CRUD unificado** — só com ADR se tabelas/códigos puderem colapsar sem enfraquecer fail-closed; hoje create Forti exige preflight H-F2-M2 + `backup_ref` obrigatório ≠ SC-134/CML.
2. **Bind WRITE genérico** — SC-134 ainda sem módulo TS trap/finally; unificar exigiria aliases/lab_class parametrizados + testes de isolamento por trilho.
3. **Trap nft / allowlist live** — scripts `deploy/host-firewall/*` + dual-VM; fora de unit puro; precisa sessão lab + evidência sanitizada.
4. **Rollback playbook / AWX** — outcomes CML (`cml-iosxe-vlan-rollback-outcome.ts`) e slugs Forti/RouterOS; unificar exige live/AWX homologado.
5. **H-F2-L2** — FSM `→PASS` com cleanup — paralelo; **não** misturado nesta fatia (`live-prerequisites` intocado no commit B-045c).

## Gates (fatia)

```
vitest unit (6 files / 73 tests)  PASS
  write-cleanup-snapshot, write-session-shape,
  f2-fortios-cleanup-precheck,
  automacao-sc134-write-session,
  automacao-f2-cml-iosxe-write-session,
  f2-fortios-write-session
pnpm --filter web typecheck       (ver commit / log)
```

## Não feito (deliberado)

- Refactor de `f2-fortios-live-prerequisites.ts` / H-F2-L2
- Worker validate RO / anti-TOFU
- I/O `.86` / AWX launch / merge / push

## Campanha

B-045c **EXTRACT_MINIMAL** · residual DEFERRED_SCOPE · **CAMPANHA_CONTINUA**.
