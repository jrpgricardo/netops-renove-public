# Permission matrix — delta F1 FortiOS leitura (sobre Inc 2)

**Status**: Especificação formal (W0) · **Data**: 2026-09-20 · **Versão**: 1.0  
**Base**: matriz Incremento 2 + prep
`docs/reports/2026-09-18-prep-rbac-contratos-f1-cml-forti.md`  
**Gate**: **SC-FTG-R** · **Contrato**: ver `api-devices-inc2-forti-delta.md`

> **Negado por padrão.** **Zero permissões novas.** Sem rota HTTP nova ⇒ sem célula nova.

---

## Permissões

Nenhuma permissão nova. Reuso Inc 2:

| Ação | Uso em SC-FTG-R |
|------|-----------------|
| `device.read` / `device.create` / `device.update` | Cadastro lab Forti |
| `device.validate` | Probe RO monitor/status |
| `device.host_identity.confirm` | Fingerprint TLS |
| `credential.create` / `read` / `rotate` / `revoke` | Alias `fortigate-lab-ro` (metadados) |
| `destination.read` / `destination.manage` | Allowlist proposta; manage só pós decisão nomeada |

| Ação hipotética | admin | gestor | engenheiro | noc | leitor |
|-----------------|:-----:|:------:|:----------:|:---:|:------:|
| (nenhuma nova) | — | — | — | — | — |

---

## Regras (não são células)

| Regra | Origem |
|-------|--------|
| Sem `automation.plan.execute` em F1 | Escopo F1 · ≠ SC-119 |
| Futuros planos Forti → `sod_policy=strict` | ADR-0039 |
| Appliance `.86` sem OpenBao/Compose/Git | Topologia · D-F-04 |
| Abort SSH `ubuntu@` | Spec US-F1 |
| Allowlist default **PROPOSED** | ADR-0020 · checklist F1 |
| Token só via secret-bridge; nunca em audit/API/evidência | ADR-0016 / 0019 |
| Host identity fail-closed — sem TOFU | ADR-0021 |
| Rota nova ⇒ célula na matriz **antes** do merge | Constitution / contratos |
