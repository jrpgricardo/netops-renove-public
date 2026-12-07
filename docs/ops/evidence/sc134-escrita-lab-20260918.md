# SC-134 — escrita lab RouterOS — abortada no pré-voo (2026-09-18)

**Gate:** SC-134 (≠ SC-134-R) · **Incremento:** `0045-piloto-lab-routeros-vlan`  
**Resultado:** `aborted` (pré-voo incompleto — **sem** launch HW)  
**Política:** Autonomia de Laboratório (`61c7abc`)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-18 |
| resultado | `aborted` |
| auth_sessao_escrita | Autonomia de Laboratório — guardas técnicos incompletos |
| t1265_sessao_id | *(não criada — pré-voo falhou antes)* |
| vm_web_dev | `lab-a` |
| vm_awx_e2e | `netops-e2e-lab` |
| device_id | `cdf36ce9-0637-4977-8496-f199ac2f6d76` |
| credential_alias_ro | `b5009-lab-ro` (retida) |
| credential_alias_write | *(ausente — T1258 não concluído)* |
| lab_class | `lab_routeros_vlan` |
| org_ambiente | `renove` / `lab` |
| playbook_ida_slug | `lab-routeros-vlan-hw` (homologado no DB nesta sessão) |
| playbook_rollback_slug | `lab-routeros-vlan-hw-rollback` |
| content_hash_ida | `38be2004be41f2f77848fa6eaa09849f22543497c193bb982cfb17a667b672f4` |
| content_hash_rollback | `0f4de028a02e4ef612528b8c6e881a7c98bd3649db30dc43f0a821593a637044` |
| target_em_git_ou_ui | `não` |
| allowlist_82_443 | `apply+remove` |
| allowlist_81_443 | `apply+remove` |
| callback_81_3443 | `apply+remove` cross-VM Rede-C (T1278 pass; ver `t1278-callback-cross-vm-20260918.md`) |
| backup_evidenciado | `não` |
| sc134r_ref | `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` (`pass`) |

## Pré-condições

| Item | pass/fail | Nota sanitizada |
|------|-----------|-----------------|
| SC-134-R verde | pass | evidência RO |
| Host identity TLS | pass | confirmado em SC-134-R |
| Alias WRITE + user box | **fail** | plataforma não cria user no RouterOS; só RO no cofre |
| Backup offline | **fail** | exige console/box; dump não versionado |
| Playbooks HW homologados | pass | inseridos/homologados no DB nesta sessão |
| Dual allowlist + trap | pass | apply e remove evidenciado |
| AWX Lab `.81` | pass parcial | up; API underlay; web→AWX ping 200 |
| Callback cross-VM `:3443` | **pass** (T1278) | Rede-C DNAT+DOCKER-USER; evidência `t1278-callback-cross-vm-20260918.md` |
| Sessão T1265 | skip | não criada (P2 pré-voo) |
| 3+1 launches | skip | sem launch |

## Tentativas (3+1)

| # | Tipo | Resultado |
|---|------|-----------|
| 1–3 | ida | `abort` — sem launch |
| R1 | rollback | `abort` — sem launch |

## Abortos P2

| Regra | Disparou? | Nota |
|-------|-----------|------|
| P2 (pré-voo) | `sim` | WRITE ausente; backup ausente; callback cross-VM incompleto |
| P2-10 backup | `sim` | sem evidência de backup offline |
| Launch HW | `não` | interrompido antes |

## Pós-sessão / cleanup

| Camada | Resultado |
|--------|-----------|
| egress `.82` `netops-sc134-w:82-*` | remove OK |
| egress `.81` `netops-sc134-w:81-*` | remove OK |
| callback `.81` | remove OK |
| `DEVICE_INSTALLATION_ALLOWLIST` | removida do `.env`; web recreate `--no-deps` |
| Credenciais RO/WRITE | RO retida; WRITE nunca criada (B-037 N/A) |
| Sessão T1265 | N/A |
| Volumes | intactos |

## Artefatos de código/ops desta sessão (não commitados automaticamente)

- `deploy/host-firewall/sc134-write-egress.sh` — apply/remove real
- `deploy/host-firewall/sc134-dual-vm.sh` — orquestração lab
- `deploy/compose/docker-compose.yml` — `AWX_BASE_URL` / `AWX_TOKEN` no serviço web

## Assinatura

- **Operador lab:** agente Cursor sob Autonomia de Laboratório  
- **Data UTC:** 2026-09-18  
- **Notas:** aborto controlado no pré-voo; **zero** escrita na RB5009; cleanup executado.
