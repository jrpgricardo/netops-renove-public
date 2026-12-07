# Checklist — SC-FTG-W · Address Object (duas fases)

**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R` · ≠ `SC-CML-IOSXE-W` · ≠ SC-134)  
**Operação tipada:** `address_object` (create → RO present → rollback delete → RO absent)  
**Decisão humana (params):** `docs/runbooks/sc-ftg-w-address-object-human-decision.md`  
**Cadastro WRITE (UI):** `docs/runbooks/fortigate-lab-write-credential-manual.md`  
**Prep checklist:** `docs/runbooks/sc-ftg-w-f2-prep-checklist.md`  
**Prep UX:** painel F2 Forti — vereditos `PENDING_WRITE_CREDENTIAL` · `PRECHECK_READY`  
**Estado deste artefato:** **Fase A** ativa neste ciclo · **Fase B** opcional e **não** autorizada agora

> **Explícito: sem I/O na appliance `.86` neste ciclo (Fase A).** Sem apply de allowlist,
> sem sessão F2 real, sem binding WRITE, sem create/delete de objeto. Preencher checkboxes
> só com fatos observados. **Não inventar** nome, IP/subnet, VDOM, policyid, token nem
> interface.

---

## Fronteiras permanentes

| Item | Regra |
|------|--------|
| Escopo mutação | **Somente** firewall address object lab |
| Fora de escopo | policy · NAT · rota · interface · VDOM · user · cert |
| Cofre / UI / Git | VMs Linux NetOps (`.82` / `.81`) — **nunca** na `.86` (D-F-04) |
| Alias WRITE | `fortigate-lab-write` — distinto de `fortigate-lab-ro` |
| Fase A (atual) | prep / preflight — **não** autoriza live |
| Fase B | sessão real **opcional** — só após Fase A verde + decisão humana |

---

## Fase A — Prep / preflight (ciclo atual)

Objetivo: governança, metadata e UX honestos. **Sem mutação.** Sem `.86`.

### A.1 Preflight (bloquear se qualquer falhar)

- [ ] F1 `SC-FTG-R` PASS + discovery parcial aceita
- [ ] Host identity TLS confirmada (anti-TOFU)
- [ ] Alias RO `fortigate-lab-ro` ativo (retido — **não** no launch WRITE)
- [ ] Alias WRITE `fortigate-lab-write` provisionado via UI/humano (metadata) — ver
      `fortigate-lab-write-credential-manual.md`
- [ ] Formulário humano preenchido (`sc-ftg-w-address-object-human-decision.md`) —
      params **vazios** até decisão; **não** inventar
- [ ] Playbook HW + rollback HW homologados (hashes) — quando existirem
- [ ] Sem overlap: SC-134 WRITE · F2 CML · SC-FTG-R autenticado paralelo na janela mutadora
- [ ] Declaração VMs autorizadas vs proibidas (`topologia-vms-netops.md`)

**Neste ciclo:** preflight live **não** iniciado · `.86` **sem** I/O · WRITE tipicamente
**ABSENT** → UX `PENDING_WRITE_CREDENTIAL`.

### A.2 Host identity TLS (planejamento)

- [ ] Revalidar pin/FP TLS antes do binding WRITE (evidência sanitizada — sem PEM completo)
- [ ] Abortar se HI divergir do cadastro F1

### A.3 Allowlist temporária `/32` (PROPOSED only)

- [ ] Documento de regra mínima origem→appliance `/32` + porta HTTPS necessária
- [ ] Tags de sessão distintas de F1 RO / SC-134 / CML
- [ ] TTL + trap cleanup (sucesso / falha / interrupt)
- [ ] **Sem** CIDR amplo · **sem** `0.0.0.0/0` · **sem** Internet
- [ ] Estado documental: **PROPOSED** — **não apply** até Fase B autorizada

### A.4 Modelo de sessão F2 Forti (sem criar)

- [ ] Tabela/rota dedicada planejada (≠ SC-134 · ≠ F2 CML)
- [ ] Fail-closed: sem WRITE / sem HI / sem operação tipada / fora de janela → recusa
- [ ] Auditoria created fail-closed
- [ ] **Nenhuma** sessão operacional na Fase A

### A.5 Veredito UX / prep (Fase A)

| Estado UI | Veredito prep | Nota |
|-----------|---------------|------|
| `awaiting_write_alias` | `PENDING_WRITE_CREDENTIAL` | **Primário** se alias WRITE ausente |
| `ready_for_f2_precheck` | `PRECHECK_READY` | Gates técnicos verdes — **ainda sem** execução real (exige alias + sessão) |
| — | `READY_FOR_EXECUTION` | **Nunca** se operação ou alias desconhecidos |

**Ciclo atual:** operação **DEFINIDA** · WRITE **ABSENT** · veredito **`PENDING_WRITE_CREDENTIAL`** ·
**sem `.86`** · **sem** botão de execução real no painel.

---

## Fase B — Sessão real (opcional; não autorizada neste ciclo)

> Só avançar após Fase A completa, formulário humano preenchido, alias WRITE presente,
> janela autorizada e decisão explícita de live. **Não** inventar params.

### B.1 Binding WRITE temporário

- [ ] Bind `fortigate-lab-write` ao device **somente** na janela da sessão
- [ ] Device permanece em RO fora da janela
- [ ] Valor **somente** OpenBao — nunca chat / Git / evidência / painel UX

### B.2 Sessão F2 Forti (server-side)

- [ ] Criar sessão F2 Forti dedicada
- [ ] Fail-closed e auditoria created
- [ ] Sem sessão → **não** há `READY_FOR_EXECUTION`

### B.3 Create Address Object

- [ ] Params vindos **somente** do formulário humano (nome / tipo / endereço / VDOM confirmed|N/A)
- [ ] Create via caminho homologado (AWX Lab `.81` quando aplicável)
- [ ] **Não** anexar a policy, NAT, rota, interface ou VDOM

### B.4 Pós-check RO (presente)

- [ ] RO confirma objeto **presente** com identidade esperada (sem dump bruto)
- [ ] Evidência stub sanitizado

### B.5 Rollback delete

- [ ] Delete catalogado do mesmo objeto
- [ ] Sem efeitos colaterais em policy/NAT/rota/interface/VDOM

### B.6 Pós-check RO (ausente)

- [ ] RO confirma objeto **ausente**
- [ ] Critério de convergência documentado

### B.7 Restaurar RO / revogar sessão / cleanup

- [ ] Remover binding WRITE — device volta a RO
- [ ] Revogar sessão F2
- [ ] Remover allowlist temporária (trap)
- [ ] Confirmar tags de sessão **= 0** no host apply
- [ ] Auditoria revoked persistida

### B.8 Meta 3+1 (quando live)

- [ ] Três idas verdes create→present
- [ ] Uma compensação rollback delete→absent
- [ ] Stub evidência em `docs/ops/evidence/` (sem segredo / sem IP de bancada)

**Neste ciclo:** Fase B = **não executar**.
