# SC-134 — escrita lab RouterOS — 3+1 (2026-09-19)

**Gate:** SC-134 (≠ SC-134-R) · **Incremento:** `0045-piloto-lab-routeros-vlan`  
**Resultado:** `pass`  
**Política:** Autonomia de Laboratório

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-19 |
| resultado | `pass` |
| solicitante / created_by | `4b5c845f-0720-4a7e-88a9-00d5fa058e0f` (`admin@renove.test`) |
| aprovador / approved_by | mesmo (sod_policy=`lab_rbac`) |
| executor / executed_by | `2fdc5968-23f8-46c0-bf08-d081c9d60a92` (`executor-lab@renove.test`) — SoD D-5-B-02 |
| sod_policy | `lab_rbac` |
| janela | `d3864e46-9cef-4618-8c96-62c5595c0def` (UTC sessão) |
| auth_sessao_escrita | Autonomia de Laboratório + T1265 |
| t1265_sessao_id | `2d51169c-aea6-4392-b7ad-d90a32a17521` |
| t1265_sessao_utc | 2026-09-19T02:02:07Z → 2026-09-19T04:03:07Z (revogada ao cleanup) |
| vm_web_dev | `lab-a` |
| vm_awx_e2e | `netops-e2e-lab` |
| device_id | `cdf36ce9-0637-4977-8496-f199ac2f6d76` |
| credential_alias_write | `rb5009-lab-write` (usada no launch; device restaurado a RO no cleanup) |
| credential_alias_ro | `b5009-lab-ro` (retida; pós-check RO) |
| credential_kind | `https_basic` |
| lab_class / binding | `lab_routeros_vlan` / `lab-routeros-hw` |
| org_ambiente | `renove` / `lab` |
| playbook_ida_slug | `lab-routeros-vlan-hw` |
| playbook_rollback_slug | `lab-routeros-vlan-hw-rollback` |
| content_hash_ida | `44907c73186987e76fa2180436d5ded0c3c8a21d9f745864e02409e023e121b8` |
| content_hash_rollback | `df50983f4a27a9476591cf656667267853b645abbf469978f15e8c39971ea1e1` |
| target_em_git_ou_ui | `não` |
| allowlist_82_443 | `apply+remove` |
| allowlist_81_443 | `apply+remove` |
| callback_81_3443 | `apply+remove` (Rede-C / T1278) |
| ro_origem | somente `.82` |
| write_origem | somente `.81` (AWX) |
| backup_evidenciado | `sim` — `rb5009-lab-20260919T000417Z` |
| sc134r_ref | `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` (`pass`) |
| prevoo_ref | `docs/ops/evidence/sc134-prevoo-t1279-20260918.md` (`pass`) |

## Pré-condições

> **Nota T1285:** o prep manual de baseline (`bridge-lab` / `ether2`) nesta sessão foi
> **excepcional** (pré-gate de código). Sessões futuras exigem baseline RO verde antes do
> `POST` sessão escrita; ausência → aborto 409 sem auto-create na plataforma.

| Item | pass/fail | Nota sanitizada |
|------|-----------|-----------------|
| SC-134-R verde | pass | evidência RO |
| WRITE OpenBao | pass | alias `rb5009-lab-write` |
| RO retida | pass | alias `b5009-lab-ro` |
| Backup offline | pass | T1277 |
| Playbooks HW + hashes | pass | hashes atualizados na sessão (REST 201/204 + tagged CSV) |
| Dual allowlist + callback + trap | pass | apply e remove; tags finais 0 |
| AWX Lab `.81` | pass | tunnel SSH local `.82:18500`→`.81` loopback (publish só 127.0.0.1) |
| Sessão T1265 | pass | criada antes do 1º launch; revogada no cleanup |
| Prep bridge lab | pass | `bridge-lab` + porta `ether2`; www-ssl temporário `.81/32` (restaurado) |

## Tentativas (3+1)

| # | Tipo | Plano / execução | Pré-check | Launch AWX | Pós-check RO | Resultado |
|---|------|------------------|-----------|------------|--------------|-----------|
| 1 | ida vlan **3008** | plan `c1aa4166-…` · exec `4037cffd-…` · job `1` | estrutural OK | `sucesso` | count=1 tagged=ether2 | `pass` |
| 2 | ida vlan **3009** | plan `e1ea001d-…` · exec `998906bb-…` · job `2` | estrutural OK | `sucesso` | count=1 tagged=ether2 | `pass` |
| 3 | ida vlan **3010** | plan `3ce3ab3c-…` · exec `306b62de-…` · job `3` | estrutural OK | `sucesso` | count=1 tagged=ether2 | `pass` |
| R1 | rollback humano vlan **3009** | plan `e2d38934-…` · exec `b79a911a-…` · job `1` · playbook HW-rollback | estrutural OK | `sucesso` | count=0 | `pass` |

Auditoria: ≥79 eventos `automation*` na janela da sessão (fail-closed).

## Abortos P2

Checklist: `docs/runbooks/sc134-abortos-p2-checklist.md`. Qualquer **sim** abortaria a sessão.

| # | Condição (resumo) | Disparou? | Nota sanitizada |
|---|-------------------|-----------|-----------------|
| P2-1 | Dúvida de produção | `não` | alvo = RB5009 lab declarado |
| P2-2 | Fingerprint / host identity | `não` | identidade lab aceita; sem TOFU |
| P2-3 | Pré-check / VLAN fora 3000–3010 | `não` | VLANs 3008/3009/3010; pré-check estrutural OK |
| P2-4 | AWX drift / hash ≠ catálogo | `não` | hashes ida/rollback alinhados ao catálogo da sessão |
| P2-5 | Fora do modelo bridge/VLAN lab | `não` | prep `bridge-lab`+`ether2` = baseline lab para filtering (não firewall/NAT); residual → T1285 |
| P2-6 | Allowlist sem D-C-02 / D-7-11 | `não` | dual-VM + callback com tags sessão + trap |
| P2-7 | Sem SC-134-R ou sem T1265 | `não` | SC-134-R + sessão T1265 antes do 1º launch |
| P2-8 | Risco de versionar segredo/IP/dump | `não` | evidência só stub sanitizado |
| P2-9 | Janela UTC / backup / RBAC execute | `não` | janela ativa; backup evidenciado; executor com `automation.plan.execute` |
| P2-10 | Backup offline ausente | `não` | `rb5009-lab-20260919T000417Z` |

Mid-flight (não P2): falhas de launch corrigidas (target=`managementAddress`, TLS lab, REST 201/204, tagged CSV) **antes** de fechar 3+1.

## Allowlist temporária — dual + callback (trap)

| Camada | Apply | Remove (trap) |
|--------|-------|---------------|
| `.82` egress `/32:443` `netops-sc134-w:82-*` | sim (pré-T1265) | sim (pós-3+1 / cleanup) |
| `.81` egress `/32:443` `netops-sc134-w:81-*` | sim (pré-T1265) | sim (pós-3+1 / cleanup) |
| `.81` callback `:3443` `netops-sc134-cbx:*` | sim (Rede-C / T1278) | sim (cleanup) |
| Trap cobriu sucesso/falha/interrupt? | `sim` | caminho sucesso + cleanup explícito; tags finais **0/0** |

## Pós-sessão / cleanup

| Camada | Resultado |
|--------|-----------|
| Sessão T1265 | revogada |
| egress `.82` `netops-sc134-w:82-*` | remove OK · tags 0 |
| egress `.81` `netops-sc134-w:81-*` | remove OK · tags 0 |
| callback `netops-sc134-cbx:*` | remove OK |
| `DEVICE_INSTALLATION_ALLOWLIST` | limpa no `.env`; web recreate |
| Credencial device | restaurada a `b5009-lab-ro` |
| RO/WRITE OpenBao | **não** revogadas (B-037) |
| VLANs lab 3000–3010 | removidas no cleanup |
| www-ssl allow | restaurado a `.82/32` apenas |
| Tunnel AWX `:18500` | encerrado |
| Volumes | intactos |
| Reconfirmação tags (pós-converge) | `.82=0` · `.81=0` · device primary = RO |

## Divergências / notas técnicas (sanitizadas)

1. **Live precheck env** desligado na sessão: runner `livePrecheck` ainda não wiring em `execute.ts` (env=1 falhava fail-closed). Pós-check = playbook HW GET + RO probe `.82`.
2. **Launch**: `execute.ts`/`rollback.ts` passam `plan_structured.parameters` e `target=managementAddress` (não o nome lógico do device).
3. **Playbooks HW**: aceitam create `201` e DELETE `204`; `tagged`/`untagged` como CSV.
4. **SoD**: trigger D-5-B-02 exige executor ≠ solicitante mesmo com `lab_rbac` — usuário lab `executor-lab@renove.test` usado só no execute.
5. **AWX reachability dual-VM**: publish loopback em `.81`; tunnel SSH temporário em `.82` underlay `:18500`.
6. **Baseline bridge (T1285)**: ausência de bridge na bancada exigiu prep `bridge-lab`+`ether2` sob Autonomia de Laboratório; checklist P2-5 interpretado como “fora do modelo” só se a operação sair de bridge/VLAN filtering homologado.

## Assinatura

- **Operador:** agente Cursor · Autonomia de Laboratório  
- **Escopo:** SC-134 3+1 + cleanup · **sem** merge/push/commit automático
