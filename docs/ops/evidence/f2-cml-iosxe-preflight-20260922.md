# F2 CML IOS-XE — preflight consolidado (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_inicial_ciclo | `703d2e1` |
| tip_prep_pos_ciclo | _(commit local após este preflight)_ |
| branch | `main` |
| gate | **SC-CML-IOSXE-W** |
| fase | preparação · **F2 live não iniciada** |
| resultado | **READY_FOR_F2** |

## Declaração

```text
Autorizadas: .82 · .81 (AWX Lab) · .85 (só iosxe-ro)
Proibidas: .86 · RB5009 · produção · Internet
```

## Fase 0 / reconciliação

| Check | Resultado |
|-------|-----------|
| SC-CML-IOSXE-R | **PASS** (`b038-f1-cml-iosxe-20260922.md`) |
| Device `iosxe-ro-lab` | presente · plataforma `ios-xe` · HI documentado F1 |
| Alias RO `cml-iosxe-lab-ro` | **ativa** (metadata) |
| Alias WRITE `cml-iosxe-lab-write` | **READY** — `ssh_password` · ativa · distinta da RO · vault_path presente (sem leitura de valor) |
| Device credential atual | ainda **RO** (rebind WRITE só na janela live) |
| Tags RO/W/SC-134 | **0** |
| Alvo | somente `iosxe-ro` / `iosxe-ro-lab` |

## Agentes A–E (ciclo desbloqueio)

| Agente | Resultado |
|--------|-----------|
| A — WRITE + catálogo | WRITE **READY** · 0051 **aplicada** neste ciclo · binding `lab_cml_iosxe_vlan`→`lab-cml-iosxe-hw` **inserido** · playbooks CML **homologados** (hashes 7780ef87… / 3125c9c4… · `rollback_mode=humano`) · SoD **strict** |
| B — AWX `.81` | **healthy** · tip `703d2e1` sync (bundle; sem `.env` cross-VM) · inventário OK · hashes MATCH · overlay callback **não** aplicado · dry-run allowlist PASS · tags 0 |
| C — pré-check / allowlist | dry-run/selftest/trap-plan **PASS** · apply **não** · pré-check estrutural 3101 **PASS** · factual VLAN via RO **DEFERRED** (sem allowlist RO nesta janela) |
| D — segurança | tip `703d2e1`: 1 **alto** (deny só por lab_class) → **corrigido** neste ciclo (deny também por slug HW) · H2–H4 já mitigados · ver adendo security-review |
| E — gates | tip `703d2e1` limpo: typecheck/lint/unit/contract/worker/trace/gitleaks/hash_playbooks **PASS** · coverage `.80` **adiado** (serialização com AWX `.81` ativo) |

## Fase 2 — prontidão

| Critério | Verde? |
|----------|--------|
| Spec/checklist | sim |
| Faixa VLAN 3100–3110 | sim |
| Playbook+rollback+hash repo | sim |
| Catálogo DB + binding 0051 | **sim** (aplicado neste ciclo) |
| WRITE ativa (alias) | **sim** |
| Device rebind WRITE | **não** (proposital até janela live) |
| SoD strict | sim |
| AWX saudável | **sim** |
| Allowlist dry-run | sim |
| Segurança 0 alto (pós-fix slug) | **sim** (código + unit) |
| Sessão escrita F2 dedicada | **não** — execute permanece fail-closed `f2_cml_iosxe_sessao_obrigatoria` até sessão ≠ SC-134 |

**Decisão**: **não** avançar Fase 3 (escrita) neste ciclo — falta sessão F2 dedicada + rebind WRITE no device + pré-check factual RO.

## F2

**READY_FOR_F2** (WRITE + AWX + catálogo/binding/hashes verdes; live bloqueada por sessão F2 + binding device + precheck factual).
