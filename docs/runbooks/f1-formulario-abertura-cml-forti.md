# Formulário de abertura — F1 CML / FortiGate (somente leitura)

**Status (2026-09-18):** **Autorizado pela Política de Autonomia de Laboratório** quando
`.85`/`.86` estiverem **declarados** na tarefa e os guardas técnicos forem respeitados.  
D-F-01/02 deixam de exigir “aguardar PM” repetitivo para lab; prioridade produto: **B-037**
antes de F1 pesado (D-F-11).  
**Uso:** registrar alvo, operador, janela e refs sanitizadas **antes** de I/O.  
**Evidência:** `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md` · Auditoria GUI: `f1-auditoria-humana-cml-forti.md`.

**Specs:** `0046-lab-cml-iosxe-leitura` / `0047-lab-fortios-leitura` — abrir sob Autonomia quando
a tarefa nomear o lab (sem formulário PM repetitivo).

---

## 1. Identificação

| Campo | Valor |
|-------|--------|
| data_utc_assinatura | YYYY-MM-DDTHH:MM:SSZ |
| autorizador_pm | |
| alvo_sessao | ☐ cml · ☐ forti · ☐ ambos (só se PM nomear ambos — D-B038-SEQ) |
| gate_id | ☐ SC-CML-R · ☐ SC-FTG-R (D-F-07) |
| referência_b037 | stub encerramento / pausa formal (sem segredo) |
| formulário_versão | 2026-09-18-f1 |

## 2. Pré-condições (lab)

- [ ] Alvo `.85` e/ou `.86` **declarado** na tarefa (Autonomia de Laboratório)
- [ ] Preferência: **B-037** concluído ou pausa formal 0045 (D-F-11) antes de F1 pesado
- [ ] SC-134 WRITE **não** em overlap pesado com a mesma janela (serializar)
- [ ] Inventário humano RO concluído ou agendado (**D-CML-03** / **D-F-08** / **D-F-09** / **D-F-12**)

## 3. Decisões nesta sessão lab

| Decisão | Estado | Notas |
|---------|--------|--------|
| **D-CML-01** / **D-F-01** | ☑ Autorizado (lab) | Abrir/usar incremento leitura lab |
| **D-CML-02** / **D-F-02** | ☑ Autorizado (lab) | Sessão RO autenticada (quem / escopo na evidência) |
| **D-CML-05** / **D-F-03** | ☐ Apply com TTL + trap | Só allowlist mínima |
| **D-F-04** / **D-CML-04** | ☐ `.82` · ☐ `.81` · ☐ outro Linux | **Nunca** OpenBao/validate na `.86` |
| **D-F-05** | ☐ `api_token` (pref.) · ☐ outro: ____ | Alias lógico Forti RO |
| **D-F-07** | ☐ SC-CML-R · ☐ SC-FTG-R | IDs de gate produto |
| **D-B038-SEQ** | ordem: ____________________ | Serializar CML vs Forti |

## 4. Operador(es) e janela (leitura — sem AWX execute)

| Campo | Valor |
|-------|--------|
| operador_principal | |
| janela_inicio_utc | YYYY-MM-DDTHH:MM:SSZ |
| janela_fim_utc | YYYY-MM-DDTHH:MM:SSZ |
| escopo_cml | ☐ controller · ☐ nó IOS-XE · ☐ ambos (metadados só) |
| escopo_forti | ☐ GUI monitor · ☐ API RO · ☐ console Proxmox (só inventário) |

## 5. Aliases RO planejados (nomes lógicos — **não criar** até auth A)

| Lab | alias_planejado | método |
|-----|-----------------|--------|
| CML | | JWT controller e/ou `ssh_*` nó |
| Forti | ex. `fortigate-lab-ro` | `api_token` (pref. D-F-05) |

## 6. Allowlist (proposta)

| Campo | Valor |
|-------|--------|
| modo | ☐ proposta_only · ☐ apply_autorizado (exige D-CML-05/D-F-03 A) |
| host/32 + portas (sanitizado) | omitir IP de bancada lab; preferir hostname NetOps oficial |
| se apply: TTL / trap remove | |

## 7. VMs

| Papel | Hostname | Autorizada? |
|-------|----------|-------------|
| Prep / OpenBao / validate | `lab-a` e/ou `netops-e2e-lab` | ☐ |
| Lab CML | `netops-cml-free` | ☐ só se alvo=cml |
| Lab Forti | `netops-fortigate-lab` (**appliance** — sem SSH `ubuntu@`) | ☐ só se alvo=forti |

**Proibidas** até nomeadas: demais VMs; RB5009/produção; escrita F2; `.85`+`.86` no mesmo ensaio sem escopo.

## 8. Invariantes de segurança

- [ ] `sod_policy=lab_rbac` **proibido** em CML/Forti (ADR-0039 → **strict** / N/A em F1)
- [ ] Sem `automation.plan.execute` / AWX de escrita nesta sessão
- [ ] Sem TOFU; fingerprint confirm explícito (sem FP completo no git)
- [ ] Sem versionar JWT, API token, PEM, serial completo, IP bancada, dump UI/API
- [ ] Forti: **nunca** Compose/Git/OpenBao na appliance `.86`

## 9. Aceite F1 (marcar só após sessão autorizada)

- [ ] Validate RO verde  
- [ ] Fingerprint confirm  
- [ ] Discovery sanitizada  
- [ ] Zero mutação no lab  
- [ ] Stub `b038-f1-<cml|forti>-YYYYMMDD.md` arquivado  

## 10. Assinatura

```text
Autorizador (PM): ____________________
Data UTC: ____________________
Este formulário NÃO autoriza F2, WRITE RouterOS, allowlist apply sob B, nem criação de credencial.
```
