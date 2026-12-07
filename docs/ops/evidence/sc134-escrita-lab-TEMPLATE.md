# Template — evidência sanitizada SC-134 (escrita lab RouterOS 3+1)

**Copiar** para `sc134-escrita-lab-YYYYMMDD.md` após a sessão de escrita autorizada.
Não reutilizar o stub ou a evidência de **SC-134-R** (leitura).

**Gate:** SC-134 (≠ SC-134-R) · **Incremento:** `specs/0045-piloto-lab-routeros-vlan`  
**Checklist:** `docs/runbooks/checklist-sessao-sc-134.md`  
**Cred WRITE (offline):** `docs/runbooks/routeros-credencial-write-manual.md`  
**Plano:** `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| resultado | `pass` \| `fail` \| `aborted` \| `PENDING_AUTH` |
| solicitante / created_by | ID NetOps (= aprovador/executor **só** se `sod_policy=lab_rbac`) |
| aprovador / approved_by | ID NetOps |
| executor / executed_by | ID NetOps com `automation.plan.execute` |
| sod_policy | `lab_rbac` \| `strict` (read-only; ADR-0039 C) |
| janela | início–fim UTC (sem IPs) |
| auth_sessao_escrita | quem / quando (D-C-01; distinta de SC-134-R) |
| t1265_sessao_id | UUID sanitizado (criada após pré-voo; antes do 1º launch) |
| t1265_sessao_utc | início–fim UTC da sessão API |
| vm_web_dev | `lab-a` |
| vm_awx_e2e | `netops-e2e-lab` (serializado) |
| device_id | UUID |
| credential_alias_write | nome lógico WRITE (nunca o valor) |
| credential_alias_ro | nome lógico RO retido |
| credential_kind | `https_basic` |
| lab_class | ex.: `lab_routeros_vlan` |
| org_ambiente | labels lógicos |
| playbook_ida_slug | slug **HW** (≠ simulador) |
| playbook_rollback_slug | slug **HW** rollback |
| content_hash_ida | 64 hex **novo** (HTTPS HW; ≠ hash HTTP:8490) |
| content_hash_rollback | 64 hex **novo** |
| target_em_git_ou_ui | `não` (obrigatório) |
| allowlist_82_443 | `apply+remove` \| `proposta` |
| allowlist_81_443 | `apply+remove` \| `proposta` |
| callback_81_3443 | `apply+remove` \| `N/A` |
| ro_origem | somente `.82` |
| write_origem | somente `.81` |
| backup_evidenciado | `sim` \| `não` (fail-closed se não) — formulário: `docs/runbooks/sc134-backup-offline-TEMPLATE.md` |
| papeis_ref | `docs/runbooks/sc134-papeis-nomes-TEMPLATE.md` |
| auth_datada_ref | `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md` |
| abortos_p2_ref | `docs/runbooks/sc134-abortos-p2-checklist.md` |
| allowlist_dual_ref | `docs/runbooks/sc134-allowlist-dual-vm-proposta.md` |

## VMs

| Papel | Hostname |
|-------|----------|
| Web / OpenBao / secret-bridge / worker RO | `lab-a` (`.82`) |
| AWX Lab — **único** HTTPS escrita | `netops-e2e-lab` (`.81`) |
| Inventário | `docs/runbooks/topologia-vms-netops.md` — **não** copiar endereços de bancada |

**Proibidas** até nomeadas: `netops-integration`, `lab-b`,
`netops-services`, `netops-cml-free`, `netops-fortigate-lab`, RB5009 fora da janela.

## Escopo

- Escrita lab bridge-vlan (`vlan_id` ∈ 3000–3010) via playbook **HW** catalogado (HTTPS 443 +
  `extra_vars.target` runtime — **nunca** simulador HTTP:8490).
- Pré/pós-check GET no **worker `.82`** (D-C-05 A).
- Launch Ansible no **`.81`**.
- Meta: **3 idas verdes + 1 rollback** humano catalogado.
- SC-134-R **não** conta para 3+1.
- Target/IP **nunca** neste arquivo nem em UI pública.

## Pré-condições

| Item | pass/fail/skip | Nota sanitizada |
|------|----------------|-----------------|
| SC-134-R verde | | referência ao arquivo de evidência RO (sem copiar segredos) |
| `sod_policy` + janela/backup | | `lab_rbac` \| `strict`; janela+backup obrigatórios |
| Alias WRITE cadastrado (pós offline) | | só alias |
| Allowlist/nftables | dual `.82`+`.81` `/32:443` + callback | D-C-02; trap sucesso/falha/interrupt |
| Sessão T1265 API | | após pré-voo; antes do 1º launch |
| Live precheck env+sessão | | sem dump REST |

## Tentativas (3+1)

| # | Tipo | Plano/execução IDs | Pré-check | Launch | Pós-check | Resultado |
|---|------|--------------------|-----------|--------|-----------|-----------|
| 1 | ida | | | | | `pass`\|`fail`\|`abort` |
| 2 | ida | | | | | |
| 3 | ida | | | | | |
| R1 | rollback | | | | | |

## Abortos P2

| Regra | Disparou? | Nota |
|-------|-----------|------|
| P2-1…P2-10 (`docs/runbooks/sc134-abortos-p2-checklist.md`) | `não` \| `sim` (#) | |

## Pós-sessão

Cleanup de aliases/usuários → **B-037** (`docs/ops/evidence/piloto-routeros-encerramento-TEMPLATE.md`) — **não** nesta evidência SC-134.

## Allowlist temporária (se autorizada) — dual + callback

| Camada | Apply UTC | Remove UTC (trap) |
|--------|-----------|-------------------|
| `.82` egress `/32:443` | | **obrigatório** se apply |
| `.81` egress `/32:443` | | **obrigatório** se apply |
| `.81` callback `:3443` | | **obrigatório** se apply |
| Trap cobriu sucesso/falha/interrupt? | `sim` \| `não` | |

## Proibido neste arquivo

Senhas, usuário REST, header Basic/Bearer, `.env`, dumps OpenBao/PG, certificados/PEM/PKCS#12,
fingerprint TLS **completo**, IP/FQDN de bancada, dump REST autenticado, claims JWT,
conteúdo de backup offline, saída bruta de UI com segredo.

## Assinatura

- **Criador / aprovador / executor:** IDs (podem ser iguais — ADR-0039)  
- **Data UTC:** ________  
- **Notas:** evidência de **escrita** lab (SC-134); distinta de SC-134-R.
