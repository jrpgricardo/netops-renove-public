# Auditoria humana — inventário RO CML / FortiGate (pré-F1)

**Status:** checklist para sessão **humana** autenticada RO. **Não** executar nesta prep (sem I/O `.85`/`.86`).  
**Pré-requisito documental:** B-037 / D-F-11 A antes do piloto Forti; serializar vs SC-134 WRITE.  
**Saída:** preencher campos **sanitizados** abaixo (ou stub em `docs/ops/evidence/`) — **nunca** colar token, senha, JWT, PEM, FP TLS completo, IP de bancada ou serial completo se a política local exigir omissão.

Referências: `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`,  
`docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md`, `f1-formulario-abertura-cml-forti.md`.

---

## A. Cisco CML (`netops-cml-free`)

### Já no repo (auditoria passiva 2026-09-18 — não reinventar)

| Item | Estado documentado |
|------|-------------------|
| Disponibilidade | UI CML²; API pública `system_information` → versão **2.10.0+build.13**, `ready: true` |
| Auth pública | `/labs`, `/licensing` → 401 (esperado sem credencial) |
| SSH pubkey | `allow_ssh_pubkey_auth: false` (API pública) |

### Pendente — humano autenticado (D-CML-03)

| Campo | Valor sanitizado | Obs. |
|-------|------------------|------|
| data_utc_auditoria | | |
| operador | | |
| edição / licença | Free \| Personal \| outro: ____ | Portal Cisco + UI auth |
| limites_nos_recursos | | números sem dump de lab |
| imagens_ios_xe_disponiveis | lista de **nomes** de imagem | sem path interno |
| labs_existentes_metadados | contagem / nomes lógicos | **sem** topologia completa no git |
| licensing_auth_ok | sim \| não \| N/A | |
| notas_isolamento | | sem CIDR prod se política omitir |

**Proibido:** JWT controller, cookie de sessão, dump `/labs` bruto, credencial de nó.

---

## B. FortiGate-VM (`netops-fortigate-lab`)

### Já no repo (auditoria passiva — appliance)

| Item | Estado documentado |
|------|-------------------|
| Natureza | Appliance FortiOS — **não** Ubuntu; sem SSH `ubuntu@`, sem Git/Compose/OpenBao local |
| API sem token | 401 (esperado) |
| GUI | SPA FortiOS presente (sem login nesta prep) |

### Pendente — humano GUI / console Proxmox RO (D-F-08 / D-F-09 / D-F-12)

| Campo | Valor sanitizado | Obs. |
|-------|------------------|------|
| data_utc_auditoria | | |
| operador | | |
| versao_fortios | | ex. `vX.Y.Z` — sem dump |
| licenca_estado | trial \| eval \| paid \| desconhecido | **D-F-08** |
| trial_remaining | (omitir se sensível) | não inventar |
| vdom | root \| lista | |
| interfaces_resumo | nomes + papel (wan/lan/lab) | **sem** IP bancada se política exigir |
| isolamento_vs_prod | sim \| não \| parcial | **D-F-09** — narrativa |
| conta_fortinet_titular | handle / org | runbook instalação |
| notas | | |

**Proibido:** API token, senha admin, config backup no git, serial completo se política omitir, SSH Linux na appliance.

---

## C. Decisões que este inventário alimenta

| Após preencher | Decisão / efeito |
|----------------|------------------|
| Licença/limites CML | fecha input para **D-CML-03** |
| Versão/licença Forti | input para **D-F-08** |
| Isolamento NIC/CIDR | input para **D-F-09** |
| Inventário GUI completo | **D-F-12** |
| Onde OpenBao/validate | ainda exige **D-F-04** / **D-CML-04** (PM) |

## D. Assinatura

```text
Operador auditoria: ____________________
PM ciente: ____________________
Data UTC: ____________________
I/O nesta prep: nenhum
```
