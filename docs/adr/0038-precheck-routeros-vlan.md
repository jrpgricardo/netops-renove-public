# ADR-0038 — Pré-check tipado RouterOS VLAN e limites `(routeros, vlan)`

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-15 (D-7-05 **B** … D-7-10)  
**Data de proposta**: 2026-09-15 · **Data de aprovação**: 2026-09-15  
**Escopo**: Incremento 0045  
**Origem**: ADR-0032 (D-5-B-06); ADR-0034 (sem CLI livre); spec 0045; contrato técnico bridge-vlan

---

## Contexto

D-5-B-06 fechou o piloto em `(cisco_ios_xe, vlan)` e `(fortios, firewall_policy)`.
RouterOS já existe no catálogo de **leitura**. Escrita VLAN em lab exige estender o
piloto, pré-checagens semânticas, pós-check somente leitura e rollback catalogado.

---

## Decisão (aprovada)

1. Incluir `(routeros, vlan)` em `automation_vendor_write_limit` e
   `PILOT_VENDOR_CLASSES` — deny-by-default preservado.
2. **Modelo VLAN (D-7-05 B)**: bridge VLAN filtering via REST
   `/rest/interface/bridge/vlan` com `bridge`, `vlan_id`, `tagged` / `untagged`.
   **Não** usar somente `/interface/vlan` neste piloto.
   Detalhe: `specs/0045-piloto-lab-routeros-vlan/contrato-tecnico-routeros-vlan.md`.
3. Pré-check na **web** (fail-closed) **e** asserts no playbook (D-7-09):
   - acesso administrativo via REST;
   - host identity (TLS) coerente com o device;
   - bridge e interfaces tagged/untagged válidas;
   - `vlan_id` ∈ allowlist lab **3000–3010** (D-7-10), com pré-check de ausência de
     conflito e confirmação no plano;
   - conflito não idempotente → `routeros_vlan_conflito` (sem merge silencioso).
4. Auth de escrita: **HTTPS Basic Auth** (`https_basic`: usuário + senha RouterOS) sobre HTTPS;
   credencial só no OpenBao; secret-bridge no launch (D-7-06).
5. Escrita só via playbook AWX catalogado (`uri` REST, `no_log`); sem raw/cli.
6. Pós-check: apenas leitura REST.
7. Rollback: playbook compensatório catalogado; disparo **humano** (D-7-07).
8. UX: seletor de playbooks homologados — não UUID manual (D-7-08).

---

## Consequências

- Trigger/CHECK de playbook e limites; códigos estáveis no contrato delta.
- Launch de rollback deve resolver `rollback_playbook_id` (task T1225).
- Sem segundo cofre AWX; OpenBao permanece SoT.

## Rastreabilidade

ADR-0032, 0031, 0034, 0016, 0019, 0037 · spec 0045 · D-7-05…10

---

## Emenda (2026-09-18) — D-7-06 / auth REST RouterOS

**Motivo:** documentação oficial MikroTik REST ([REST API — RouterOS](https://help.mikrotik.com/docs/spaces/ROS/pages/47579162/REST+API))
define autenticação por **HTTP Basic Auth** (usuário/senha de console), não `Authorization: Bearer`.
Implementação alinhada: **B-034** (`https_basic` — catálogo, cofre, worker, UI).

**Demais pontos da decisão permanecem.**

---

## Emenda (2026-09-18) — gate server-side SC-134 hardware (**código implementado**)

**D-C-01/02/03/04/06/07 (lab):** **Autorizado pela Política de Autonomia de Laboratório**
(`CLAUDE.md`) — deixam de exigir formulário PM repetitivo para RB5009 lab / VMs lab.
Guardas técnicos (sessão server-side, allowlist mínima, pré/pós-check, evidência, cleanup)
permanecem obrigatórios.

**Implementação (T1265 — código feito):**

- Tabela `automation_sc134_write_session` (migração `0048`) — estado server-side auditado.
- Execute/rollback: HW (`lab_routeros_vlan` ∧ inventory ≠ `sim-routeros-vlan`) sem sessão ativa →
  **`409 sessao_escrita_nao_autorizada`** (antes do pré-check/launch).
- Simulador Compose `sim-routeros-vlan` permanece permitido.
- Rotas `/api/automacao/sc134-write-sessions*` reusam `automation.window.read|manage`.
- Live flag deriva da sessão DB quando resolvida — nunca cookie/header/env como auth.

**Timing operacional:** criar/validar sessão API **após** pré-voo técnico verde e **antes** do
primeiro launch HW. Cleanup de sessão e allowlists no trap.

Rastreio: `T1265` em `specs/0045-piloto-lab-routeros-vlan/tasks.md` (`done`).

---

## Emenda (2026-09-18) — caminho de execução SC-134 (arquitetura dual-VM)

O launch de **escrita** não sai do worker `.82`.

| Fluxo | Iniciador | VM |
|-------|-----------|-----|
| GET pré/pós-check / validate | container **worker** | **`.82`** |
| Orquestração / OpenBao / secret-bridge | **web** | **`.82`** |
| Escrita HTTPS (Ansible `uri`) | **`awx-lab-api`** | **`.81`** (único) |
| Callback job | `awx-lab-api` → web:`3443` | **`.81` → edge `.82`** |

**Decisões D-C (lab) — Autonomia de Laboratório:**

- **D-C-01 / D-C-07:** sessão escrita + janela/backup/operador(es) documentados na evidência
  (sem bloquear por formulário PM repetitivo).
- **D-C-02:** allowlist independente `.82` e `.81` `/32` TCP 443 + callback `.81` + trap
  sucesso/falha/interrupt — **aplicável** no lab sob a política.
- **D-C-03:** papéis VM acima.
- **D-C-06 (revisada):** playbook HW próprio (T1271) + novo `content_hash`, HTTPS 443,
  `extra_vars.target` só em runtime. **Proibido** reutilizar o simulador HTTP:8490.
- **D-C-04:** WRITE ≠ RO; origem WRITE só `.81`; RO origem só `.82`.
- Target/IP **nunca** em git, inventário estático, logs, evidência sanitizada ou UI pública.

**SC-134 lab** é **executável** sob Autonomia de Laboratório quando: dual-allowlist + playbook HW
homologado + WRITE + backup + sessão T1265 + pré/pós-check + trap estiverem verdes.
Produção / não-lab: **fora**.

Runbooks: `sc134-formulario-autorizacao-operacional.md` (checklist de guardas), 
`sc134-allowlist-dual-vm-proposta.md`, `checklist-sessao-sc-134.md`.
