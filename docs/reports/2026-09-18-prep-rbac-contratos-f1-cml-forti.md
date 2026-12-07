# Contratos / RBAC — prep F1 CML & FortiGate (sem rotas novas)

**Data**: 2026-09-18 · **Tipo**: planejamento · **Sem código / sem commit nesta onda autónoma**  
**Base**: auditoria B-038 · ADR-0039 · matrizes Inc 2 / 0044

---

## Princípio

**Zero permissões novas** enquanto não houver rota HTTP nova. Célula ausente = deny-by-default.

## F1 — ações existentes (reuso)

| Ação | Uso |
|------|-----|
| `device.read` / `create` / `update` | Cadastro lab |
| `device.validate` | I/O RO |
| `device.host_identity.confirm` | Fingerprint |
| `credential.create` (admin) | Alias RO no OpenBao Linux |
| `destination.read` / `manage` | Allowlist proposta; manage só pós-auth apply |

## F2 — ações existentes (reuso)

Todas `automation.plan.*`, `automation.execution.*`, `automation.catalog.*`, `automation.window.*`, `automation.vendor_limit.*`, `automation.inventory.binding.*`, `automation.awx.health.read`, `automation.catalog.align.read`.

## Regras não-RBAC (obrigatórias)

| Regra | Fonte |
|-------|--------|
| `sod_policy=lab_rbac` só `lab_routeros_vlan`+(routeros,vlan) | ADR-0039 |
| CML / Forti / simulador / ambíguo → **`strict`** | ADR-0039 |
| Cliente nunca envia `sod_policy` | contrato / `.strict()` |
| Sem `lab_class` → `alvo_nao_laboratorio` | 0044 |
| Vendor limit deny-by-default | ADR-0032 |

## Gaps (não são células novas)

1. IDs de gate produto (SC-CML-R / SC-FTG-R) — D-F-07  
2. `lab_class` HW novos (dados/seed)  
3. Copy UX específica (hoje SC-134/RouterOS)  
4. Auth de sessão RO vs WRITE nomeadas  

## Se surgir rota nova

Publicar OpenAPI **e** célula na matriz **antes** do merge.
