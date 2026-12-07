# ADR-0039 — Aprovação lab RouterOS: `sod_policy` no plano (opção C)

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-18  
**Escopo**: Incremento `0045-piloto-lab-routeros-vlan` / SC-134 / `lab_routeros_vlan`  
**Relacionados**: ADR-0028 (D-5-02/D-5-04), ADR-0031 (D-5-B-02), ADR-0037, ADR-0038  
**Implementação de código**: T1266–T1270 (migração `0047`, `resolverSodPolicy`, gates approve/reject/launch, testes, UX/contrato)

---

## Contexto

O Corte A/B exige segregação de **pessoas** (aprovador ≠ solicitante; executor ≠ solicitante),
incluindo constraint `ck_auto_aprovacao`. No lab RouterOS isso atrasa o piloto SC-134; a
isenção precisa ser **explícita, imutável e auditável por plano**, sem relaxar SoD para
simuladores, outros vendors ou produção.

---

## Decisão — opção C: coluna `sod_policy` no plano

### Coluna

| Campo | Tipo | Mutabilidade |
|-------|------|----------------|
| `automation_plan.sod_policy` | `text` NOT NULL · enum `{ lab_rbac, strict }` | **Imutável** após INSERT (sem UPDATE de aplicação) |

### Quem define

**Somente o servidor** na **criação** do plano (`automation.plan.create`).  
Cliente **não** envia nem sobrescreve `sod_policy`.

### Como o servidor escolhe

| Valor | Quando |
|-------|--------|
| **`lab_rbac`** | Alvo do plano resolvido como **`lab_class = lab_routeros_vlan`** **e** par piloto **`(routeros, vlan)`** |
| **`strict`** | Qualquer outro caso: simuladores (`simulador_*`), outros vendors/classes, produção, binding ausente, escopo indefinido ou ambíguo |

Fail-closed: dúvida → **`strict`**.

### Regras de runtime

**Quando `sod_policy = lab_rbac`**, o mesmo usuário **pode** criar, aprovar e executar **se e só se**:

1. Possui `automation.plan.create`, `automation.plan.approve` e `automation.plan.execute` (nas ações respectivas); e  
2. Permanecem válidos: **janela**, **allowlist**, **pré-check**, **backup**, **limites de fornecedor**, **rollback** e **abortos P2**; e  
3. Sessão escrita SC-134 / guardas técnicos (sessão server-side, allowlist, pré-check)
   quando o caminho for hardware lab — cobertos pela Autonomia de Laboratório.

**Quando `sod_policy = strict`**: manter SoD atual (D-5-04 / D-5-B-02):
- `approved_by` ≠ `created_by`;
- `executed_by` ≠ `created_by`;
- `ck_auto_aprovacao` / guardas de aplicação equivalentes.

### Auditoria

Sempre gravar `created_by`, `approved_by`, `executed_by` (e eventos), **mesmo quando iguais**
sob `lab_rbac`. Incluir `sod_policy` nos params mascarados de create/approve/execute quando útil.

### Constraint de banco (wave de implementação)

Substituir ou condicionar `ck_auto_aprovacao` para:

- permitir `approved_by = created_by` **somente** se `sod_policy = 'lab_rbac'`;
- manter proibição se `sod_policy = 'strict'`.

Execute SoD na aplicação (`awx-launch`) e no trigger `forbid_automation_execution_same_requester`
(D-5-B-02), gated pelo mesmo campo — simétrico a `ck_auto_aprovacao` (migração `0049`).

### Produção / risco alto

Política futura pode forçar `strict` (ou SoD adicional) por ambiente/risco — **fora** deste piloto.
Não há caminho de cliente para pedir `lab_rbac` em produção.

### D-C-07

Nomear **operador(es)**, **janela UTC** e **backup offline** na evidência (podem ser a mesma
pessoa sob `lab_rbac`). **Autorizado pela Política de Autonomia de Laboratório** — não exige
formulário PM repetitivo no lab; guardas técnicos permanecem.

---

## Emenda (2026-09-18) — Autonomia de Laboratório

Isenção `lab_rbac` e execução SC-134 lab alinhadas a `CLAUDE.md` (Autonomia de Laboratório).
Produção / risco alto / alvo não declarado → `strict` + decisão PM.

## Consequências

- Modelo de dados 0045 e contratos delta documentam `sod_policy`.  
- Implementação T1266–T1270: migração `0047`, `resolverSodPolicy`, gates approve/reject/launch, testes e UX.  
- SoD de pessoas permanece fail-closed sob `strict`; isenção apenas com `lab_rbac` + RBAC.
