# Template — evidência sanitizada SC-134-R (leitura RB5009)

**Copiar** para `sc134r-leitura-rb5009-YYYYMMDD.md` após a execução live, ou atualizar o
stub `sc134r-leitura-rb5009-PENDING.md`.

**Gate:** SC-134-R · **Incremento:** `specs/0045-piloto-lab-routeros-vlan` · T1252  
**Runbook:** `docs/runbooks/fase-b-leitura-rb5009.md`  
**Checklist:** `specs/0045-piloto-lab-routeros-vlan/checklists/fase-b-leitura.md`

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DD |
| resultado | `pass` \| `fail` \| `PENDING_EXECUTION` |
| vm_hostname | `lab-a` |
| auth_sessao_leitura | quem / quando (sem segredos) |
| operador | |
| device_id | UUID |
| credential_alias | nome lógico (nunca o valor) |
| credential_kind | `https_basic` (RO) |
| lab_class / marcação | ex.: `lab_routeros_vlan` |
| org_ambiente | labels lógicos (sem endereços) |

## VMs

| Papel | Hostname |
|-------|----------|
| **Autorizada** | `lab-a` |
| Inventário | ver `docs/runbooks/topologia-vms-netops.md` — **não** copiar endereços aqui |

**Proibidas neste ensaio:** demais VMs NetOps para validate RB5009; apply nftables;
AWX / escrita; hardware fora da bancada lab aprovada.

## Escopo

- Cadastro + validate HTTPS REST + confirm identidade + discovery **somente leitura**.
- Sem AWX, sem write no equipamento via NetOps, sem apply de firewall.
- SC-134-R **não** conta para meta 3+1; **não** desbloqueia T1241 sozinho.

## Checklist AC-B01…AC-B08

| ID | Critério (resumo) | pass/fail/skip/PENDING | Nota sanitizada |
|----|-------------------|------------------------|-----------------|
| AC-B01 | Device lab; org/ambiente corretos | | `device_id` |
| AC-B02 | Validate + credencial RO → sucesso conectividade | | veredito |
| AC-B03 | Discovery resource (modelo/versão/serial/uptime) | | kinds presentes |
| AC-B04 | Confirm host identity (não TOFU) | | evento / kind |
| AC-B05 | Falhas classificadas (Inc 2) | | vereditos amostrados |
| AC-B06 | Este arquivo sem segredo/endereço/FP completo | | revisão humana |
| AC-B07 | RBAC validate/confirm; auditoria | | sem payload |
| AC-B08 | Retenção RO até fim do piloto (D-B-09 A); revoke+limpeza offline só no encerramento (D-B-10 A) | | retenção agora |

## Validate / identidade / discovery

| Passo | Veredito / kind | Nota |
|-------|-----------------|------|
| Validate #1 | | |
| Host identity | `pending` → confirmado \| `untrusted` \| N/A | **sem** FP completo |
| Validate #2 (pós-confirm) | | |
| Discovery kinds | `model` / `os_version` / `serial_number` / `uptime` / … | `present` \| `absent` \| `deferred` (D-B-06) |

## Revoke (AC-B08)

| Item | Valor |
|------|--------|
| Destroy / rotação OpenBao (alias RO) | `retenção D-B-09` (piloto ativo) \| `sim` (encerramento) \| `não` |
| Limpeza **offline** do usuário REST RO no equipamento (D-B-10 A) | `N/A (retenção — sem revoke ainda)` \| `sim` \| `não` |
| Config do device alterada via NetOps write? | **não** (obrigatório) |

## Abortos disparados

| Regra (A1–A8) | Disparou? | Nota |
|---------------|-----------|------|
| | `não` \| `sim` | |

## Proibido neste arquivo

Senhas, usuário REST, header Basic/Bearer, `.env`, dumps OpenBao/PG, certificados/PEM/PKCS#12,
fingerprint TLS **completo**, endereço IP/FQDN de bancada, dump REST autenticado, claims JWT,
saída bruta de UI com segredo.

## Assinatura

- **Operador de Plataforma:** ________________  
- **Data UTC:** ________  
- **Notas:** evidência de **leitura** (SC-134-R); **não** autoriza SC-134 / T1241 / AWX write.
