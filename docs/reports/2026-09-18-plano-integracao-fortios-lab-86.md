# Plano — FortiGate-VM (`.86`) · preparação documental (em espera)

**Data**: 2026-09-18 (corrigido) · **Tipo**: documentação / planejamento  
**Status**: **EM ESPERA** — sem integração; sem I/O FortiGate (SSH/HTTPS/API/console automatizado)  
**Modelo factual**: `10.0.2.86` **é o próprio FortiGate-VM** (appliance FortiOS), **não** um host Linux com FortiGate aninhado.  
**Backlog**: **B-038** · Runbook: `docs/runbooks/instalacao-fortigate-lab-planejamento.md`  
**Plano irmão**: `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md`

---

## Declaração de VMs (prep documental)

```text
VMs autorizadas (somente docs / probes ICMP já feitos):
  lab-a (10.0.2.82) — redação de documentação
  netops-fortigate-lab (10.0.2.86) — alvo lab futuro; agora só alcance ICMP histórico (sem I/O)

VMs proibidas nesta fase:
  Qualquer SSH/HTTPS/API/console automatizado ao FortiGate (.86)
  netops-integration (.80), netops-e2e-lab (.81) — carga/AWX
  lab-b (.83), netops-services (.84), netops-cml-free (.85)
  RB5009 / hardware real / produção
  nftables apply; merge/push; alteração de VM
```

---

## Modelo corrigido (obrigatório)

| Afirmação | Estado |
|-----------|--------|
| `.86` = FortiGate-VM (FortiOS) | **Verdadeiro** — inventário e IP de gestão do appliance |
| `.86` = Linux host com nested KVM / Ubuntu SSH | **Falso** — removido do planejamento |
| Stack NetOps (web/OpenBao/Compose/Git) em `.86` | **Não aplicável** — NetOps roda em VMs Linux (`.82` / `.81` / etc.) |
| Acesso futuro de inventário humano | Console/GUI FortiGate **somente leitura**, quando PM autorizar (D-F-12) |
| SSH Linux a `.86` | **Proibido / inexistente** neste desenho |

---

## Parte A — Auditoria passiva já feita (sem I/O FortiOS)

### A.1 Confirmado (2026-09-18 a partir de `.82`)

| Item | Resultado |
|------|-----------|
| Inventário | `netops-fortigate-lab` / `10.0.2.86` / lab FortiGate-VM |
| ICMP `.86` | **UP** (histórico; não repetir I/O nesta correção) |
| Rota L3 | Mesmo `/24` lab que NetOps |
| Allowlist repo / cadastro NetOps do appliance | Ausentes |
| Credenciais | Não lidas nem exibidas |

### A.2 Não verificado (permanece aberto)

Licença/eval, versão FortiOS, HTTPS/SSH admin, interfaces, isolamento vs CIDR prod, serial/VDOM — **somente** via console/GUI RO humana (D-F-12) ou portal Fortinet, quando autorizados. **Não** via SSH Linux, HTTPS/API automatizados nesta fase.

### A.3 Conclusão

Appliance `.86` alcançável por ICMP no lab; **integração NetOps não iniciada**; planejamento **em espera** até B-037 + decisões restantes.

---

## Parte B — Integração futura (rascunho — **não iniciar**)

Espelha Inc 2 + Corte B/0044 + gates 0045. **Sem código nesta entrega.**

| Fase | Escopo | Pré-condição |
|------|--------|--------------|
| **F0** | Docs / espera (agora) | — |
| **F1** | Leitura API (`api_token` + fingerprint + discovery monitor) | D-F-01 elevado + D-F-02 **A** + D-F-08/09 |
| **F2** | `firewall_policy` governada (pré/pós/rollback AWX) | F1 verde + D-F-10 |
| **Simulador** | SC-119 / `simulador_fortios_policy` em `.81` | Independente de `.86` |

### B.1 Validate / discovery (F1 — futuro)

- Worker: `apps/worker/netops_worker/devices/fortios.py` (`api_token` → monitor status; pin TLS).
- NetOps/OpenBao: em **`.82` ou `.81`** (D-F-04) — **nunca** “stack em `.86`”.
- Fingerprint: operador via console/GUI ou procedimento offline; confirm `device.host_identity.confirm` (nunca TOFU).
- Allowlist: **proposta-only** enquanto D-F-03 = **B**.

### B.2 Escrita `firewall_policy` (F2 — futuro)

Pré-check tipado + playbooks HTTPS reais + pós-check + rollback `status=disable`; novo `lab_class` HW; AWX em `.81`; sessão escrita distinta (D-F-10).

Detalhe técnico legado (códigos ADR-0021, RBAC Inc 2/0043, UX): permanece válido como rascunho interno — **não** autoriza execução.

---

## Parte C — Decisões PM

### C.1 Ratificadas (2026-09-18)

| ID | Escolha | Registro |
|----|---------|----------|
| **D-F-01** | **B** | **Não** abrir incremento Forti agora — só B-038 docs |
| **D-F-02** | **B** | **Sem** sessão RO Forti |
| **D-F-03** | **B** | Allowlists **somente proposta** — sem apply |
| **D-F-10** | **Adiado** | Auth escrita F2 / papéis / gate HW — após F1 |
| **D-F-11** | **A** | Concluir RouterOS / **B-037** antes do piloto Forti |

### C.2 Abertas (sem I/O)

| ID | Tema | Notas |
|----|------|-------|
| **D-F-04** | Onde roda validate/OpenBao | **A** `.82` · **B** `.81` · **C** outro Linux NetOps — **não** `.86` (appliance) |
| **D-F-05** | Método RO | Preferência prep: só `api_token` |
| **D-F-06** | `lab_class` HW | Ex. `lab_fortios_policy` quando F2 |
| **D-F-07** | IDs de gate produto | ≠ SC-134 / ≠ SC-119 |
| **D-F-08** | Licença / versão FortiOS | Antes de F1 |
| **D-F-09** | Isolamento NIC / CIDR prod | Antes de afirmar “sem rota prod” |
| **D-F-12** | Auditoria futura | Console/GUI FortiGate **somente leitura** (humano) — inventário licença/versão/interfaces; **não** SSH Linux; **não** API/HTTPS automatizado pelo agente até auth explícita |

### C.3 Próximos passos (só após D-F-01/02 elevarem)

1. Manter **espera** até **B-037** (D-F-11 **A**).  
2. Opcional: D-F-12 com operador humano em console/GUI RO.  
3. Fechar D-F-04/08/09 → propostas allowlist → só então D-F-02 **A**.

---

## Parte D — Inventário técnico (repo)

| Área | Paths |
|------|--------|
| Worker RO | `apps/worker/netops_worker/devices/fortios.py` |
| Sims / playbooks | `servidor_fortios*.py`, `lab_fortios_fw_policy.yml`, rollback |
| ADRs | 0019–0021, 0032, 0034, 0036 |
| Specs | 002, 0043, 0044 |

---

## O que permanece fora de escopo agora

Abrir incremento; sessão RO/WRITE; credenciais; allowlist apply; AWX HW; qualquer I/O ao FortiGate; SSH Linux a `.86`; commit/merge/push desta correção (salvo pedido PM).
