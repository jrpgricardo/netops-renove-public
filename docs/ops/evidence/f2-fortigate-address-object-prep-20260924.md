# Prep F2 FortiGate · address_object — 2026-09-24/25

**Gate:** `SC-FTG-W`  
**Ciclo:** operação tipada + sessão/modelo + simulador — **sem** mutação na appliance · **sem** I/O autenticado `.86`  
**Operação:** **`address_object`** (`command_class=address_object`) — **DEFINED** / **PREPARED**  
**Veredito SC-FTG-W:** **`PENDING_WRITE_CREDENTIAL`**  
**Bloqueio restante:** `fortigate-lab-write` **ABSENT** (bloqueia sessão real / 3+1)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T01:05Z |
| tip_inicial_ciclo | `377b6cc` |
| tip_integracao_merges | `59f732f` |
| tip_final | `39b3c3b` (feat `6713e24`) |
| f1_gate | `SC-FTG-R` **PASS** |
| f1_device | `fortigate-lab-ro` |
| f1_hi | TLS confirmada (F1) |
| f1_discovery | parcial (sem inventar campos) |
| f2_mutacao | **não** |
| f2_sessao_forti | **0** ativas |
| allowlist_live | **não** aplicada · `DEVICE_INSTALLATION_ALLOWLIST` vazio |
| command_class | **`address_object`** |
| lab_class | **`lab_fortios_address_object`** |
| playbook_sim | `lab-fortios-address-object` / rollback |
| playbook_hw | **não homologado** (`lab-fortios-address-object-hw*` reservado; `ehPlaybookHwF2FortiosHomologado=false`) |
| object_name / subnet | parâmetros de sessão futura — **não** inventados |
| vdom | **não** inventado · barrado em params/playbook |
| write_alias | `fortigate-lab-write` **ABSENT** |
| ownership | `netops-f2:<correlation>` (rollback) |

## Entregas por agente

| Agente | Entrega |
|--------|---------|
| A | Spec `address_object`, tasks, checklist, template evidência |
| B | Migração `0053`, sessão F2 Forti, SoD, gates execute/rollback, testes |
| C | Playbooks sim + inventário + hashes + simulador HTTP |
| D | Revisão fail-closed → **APPROVE_WITH_FIXES** (alto/médio corrigidos) |
| E | UX readiness PREPARED + runbooks SC-FTG-W address_object |
| F | Integração, gates, coverage `.80`, evidência |

## Correções pós-revisão D (alto/médio)

| Item | Ação |
|------|------|
| Prefixo `netops-lab-` dead-code | `validateF2FortiosAddressParams` ligado em `runPrecheck`; playbook `match('^netops-lab-')` |
| Sessão pós-precheck | 2ª linha Forti em `execute.ts` (espelha CML/SC-134) |
| Slug sim vs HW | HW = `lab-fortios-address-object-hw*`; sim permanece sem exigir sessão por slug |

## Gates

| Gate | Onde | Resultado |
|------|------|-----------|
| typecheck | `.82` | PASS |
| lint | `.82` | PASS |
| unit (fatia + suite) | `.82` | PASS |
| contract | `.82` | PASS |
| worker gates | `.82` | PASS (ruff/mypy/pytest + pisos) |
| trace:check | `.82` | PASS |
| hash_playbooks.sh --check | `.82` | PASS |
| gitleaks staged | `.82` | PASS (leaks locais só em `secrets/` gitignored) |
| coverage:gate | `.80` | PASS · All files ~79.9% · `lib/automacao` **90.09%** |
| E2E/axe | `.81` | **não concluído** — login E2E retornou 303≠204 (ambiente sem web/state estável); fatia UI coberta por unit `f2-fortios-readiness` |

## Ops confirmados (lab `.82`)

| Check | Estado |
|-------|--------|
| Sessões F2 Forti ativas | **0** |
| Alias `fortigate-lab-write` | **0** |
| Alias `cml-iosxe-lab-write` | **ativa** · devices vinculados **0** · **RETAIN** |
| Alias `fortigate-lab-ro` | ativa |
| B-037-E3 | **PENDING_OFFLINE** (inalterado) |
| I/O `.86` neste ciclo | **nenhum** |

## Segurança (parecer)

| Severidade | Achados |
|------------|---------|
| Bloqueador | nenhum após correções D |
| Alto | mitigados (validador + playbook prefix + pós-precheck sessão) |
| Médio | WRITE ausente (esperado); residual HW playbook futuro |
| Baixo | CML WRITE unbound retido; assimetria `vdom` vs `vdom_write` alinhada |

## Confirmações

- [x] Sem push / sem merge remoto  
- [x] Sem I/O Forti `.86` / sem escrita appliance  
- [x] Sem inventar VDOM / policyid / subnet de appliance  
- [x] Sem criar alias WRITE / sem segredo versionado  
- [x] Sem AWX mutador live / allowlist live / sessão F2 Forti real  
- [x] Sem tocar fatos F1/F2 CML / RouterOS / produção  
- [x] Operação tipada DEFINED → veredito **PENDING_WRITE_CREDENTIAL**
