# Modelo — papéis SC-134 + `sod_policy` (ADR-0039 C)

**Gate**: SC-134 · **D-C-07 Autorizado (lab)** pela Política de Autonomia de Laboratório.  
**Registro**: `sc134-autorizacao-datada-TEMPLATE.md`

---

## `sod_policy` (no plano — só servidor)

| Valor | Significado |
|-------|-------------|
| `lab_rbac` | Plano lab RouterOS (`lab_routeros_vlan` + `routeros/vlan`) — mesmo ator pode create/approve/execute se tiver as 3 permissões |
| `strict` | Simuladores / outros vendors / produção / ambíguo — SoD de pessoas obrigatório |

Cliente **não** escolhe. Imutável após create.

---

## Papéis de auditoria

| Campo | Permissão | Sob `lab_rbac` | Sob `strict` |
|-------|-----------|----------------|--------------|
| `created_by` | `automation.plan.create` | — | — |
| `approved_by` | `automation.plan.approve` | pode = `created_by` | ≠ `created_by` |
| `executed_by` | `automation.plan.execute` | pode = `created_by` | ≠ `created_by` |

Sem `automation.plan.execute` → outro usuário executa (qualquer `sod_policy`).

---

## Fluxo

```text
create (server seta sod_policy) → approve (RBAC + regra sod) → execute na janela
  + allowlist + pré-check + backup + limites + rollback + abortos P2
```

---

## Placeholders (auth D-C-07)

```text
operador_principal: ____________________
executor_alternativo: ____________________  # se principal sem execute
```

**Enquanto sessão lab**: preencher operadores/janela na evidência (Autonomia de Laboratório).
