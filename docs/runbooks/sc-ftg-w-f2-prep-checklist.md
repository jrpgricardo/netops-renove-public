# Checklist — SC-FTG-W (F2 FortiGate lab) — preparação · Fase A

**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R` · ≠ `SC-CML-IOSXE-W` · ≠ SC-134)  
**FR prep:** `docs/reports/2026-09-24-f2-fortigate-prep-spec.md`  
**FR operação tipada:** `docs/reports/2026-09-24-f2-fortigate-address-object-spec.md`  
**F1 pré-req:** `docs/runbooks/sc-ftg-r-leitura.md` · evidência `b038-f1-forti-20260921.md`  
**Fases:** `docs/runbooks/sc-ftg-w-address-object.md` — **A** prep/preflight · **B** sessão real opcional  
**WRITE UI:** `docs/runbooks/fortigate-lab-write-credential-manual.md`  
**Estado deste ciclo:** **Fase A** · operação **`address_object` DEFINED** · WRITE **ainda pendente** ·
sem escrita na appliance · sem allowlist live · sem sessão F2 real

> Preencher checkboxes só com fatos observados. Não inventar VDOM, policyid, interface,
> subnet/IP de bancada, token ou IDs de appliance.

---

## 0. Fronteiras

- [x] Alvo declarado lab: `netops-fortigate-lab` (appliance FortiOS)
- [x] Cofre / UI / Git **somente** em VM Linux NetOps (D-F-04) — nunca na `.86`
- [x] Sem reuso de sessão/playbook/alias/faixa VLAN de RouterOS ou CML
- [x] Sem escrita policy/NAT/rota/interface/VDOM/objeto neste ciclo de prep
- [x] Escopo F2 tipado **sem** attach a policy/NAT/rota/interface/VDOM/user/cert
- [x] Fase B (sessão real) **não** autorizada neste ciclo

---

## 1. Pré-condições F1 (obrigatórias)

- [x] `SC-FTG-R` PASS (`validate_success` + HI TLS)
- [x] Discovery parcial aceita sem inventar campos
- [x] Alias RO `fortigate-lab-ro` ativo
- [x] Allowlist F1 removida pós-sessão (cleanup)

---

## 2. Credencial WRITE (pendente — humano via UI)

- [ ] Alias metadata `fortigate-lab-write` criado via UI/humano
      (`fortigate-lab-write-credential-manual.md`)
- [ ] Método `api_token` **WRITE** distinto do RO
- [ ] Valor **somente** no OpenBao — nunca chat/Git/evidência
- [ ] Ownership / expiry / revogação documentados (sem segredo)
- [ ] VDOM só se conhecido (`confirmed:…` ou `N/A`) — **nunca** inventar
- [ ] Device permanece em RO até binding temporário na **Fase B**

**Estado 2026-09-24 (ciclo address_object):** alias WRITE **ABSENT** → veredito
**`PENDING_WRITE_CREDENTIAL`**.

---

## 3. Operação tipada (DEFINIDA)

- [x] Operação F2 concreta definida: **`address_object`** (`command_class=address_object`)
- [x] Fluxo: create → RO verify present → rollback delete → RO verify absent
- [x] `lab_class` binding: **`lab_fortios_address_object`** (sim/catálogo; HW futuro documentado à parte)
- [x] Parâmetros declarados sem inventar valores: `object_name`, tipo/subnet|ip, `vdom` opcional/`null`,
      justification, session, backup_ref, correlation, ownership/rollback scope
- [ ] Playbook HW + rollback HW + hashes CONTENT_HASHES (após Phase 5 sim + incremento HW)
- [ ] Pré-check RO do estado alvo documentado (valores só na sessão futura)
- [ ] Pós-check + critério de convergência + 3+1

**Estado 2026-09-24:** operação **DEFINED** · execução ainda bloqueada por WRITE + catálogo/playbook.

---

## 4. Sessão F2 Forti (modelo — sem criar agora)

- [ ] Migração tabela dedicada (≠ SC-134 · ≠ F2 CML)
- [ ] Rotas API + RBAC `automation.window.*` (rotas novas)
- [ ] Fail-closed: sem sessão / fora de janela / sem WRITE / sem HI / sem operação tipada
- [ ] Auditoria created/revoked fail-closed
- [ ] **Nenhuma** sessão operacional neste ciclo de prep (Fase A)

---

## 5. Allowlist (planejamento apenas)

- [ ] Documento de allowlist **temporária mínima** (PROPOSED) — sem apply
- [ ] Cleanup trap (sucesso/falha/interrupt) planejado
- [ ] Sem CIDR amplo / `0.0.0.0/0` / Internet

**Estado 2026-09-24:** allowlist live **não** aplicada.

---

## 6. SoD / RBAC / backup

- [ ] `sod_policy=strict` no plano futuro
- [ ] Backup/evidência aplicável antes do 1º launch (`backup_ref`)
- [ ] Aprovador ≠ solicitante

---

## 7. Veredito prep (Fase A)

| Veredito | Quando |
|----------|--------|
| `PENDING_OPERATION_DEFINITION` | Operação tipada Unknown (**resolvido** — ver FR address_object) |
| `PENDING_WRITE_CREDENTIAL` | Operação DEFINED + alias WRITE ausente (**atual**) |
| `PRECHECK_READY` | Gates técnicos verdes (F1 + HI + op + WRITE metadata) — **ainda sem** mutação; execução exige alias + sessão |
| `READY_FOR_EXECUTION` | **Nunca** se operação ou alias desconhecidos (prep não emite este veredito) |
| `BLOCKED` | F1/HI falhos ou política |

**Veredito atual:** `PENDING_WRITE_CREDENTIAL` (operação **`address_object` DEFINED** · Fase A).

**Sinônimo legado:** `READY_FOR_F2_PRECHECK` ≡ `PRECHECK_READY` (UX alinhada ao código).
