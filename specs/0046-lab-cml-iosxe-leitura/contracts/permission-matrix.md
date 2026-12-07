# Permission matrix — delta F1 CML / IOS-XE leitura (sobre Inc 2)

**Status**: Especificação formal (W0) · **Data**: 2026-09-20 · **Versão**: 1.0  
**Base**: matriz Incremento 2 (dispositivos / credenciais) + prep
`docs/reports/2026-09-18-prep-rbac-contratos-f1-cml-forti.md`  
**Gate**: **SC-CML-R** · **Contrato**: ver `api-devices-inc2-cml-delta.md`

> **Negado por padrão.** **Zero permissões novas.** Sem rota HTTP nova ⇒ sem célula nova.

---

## Permissões

Nenhuma permissão nova. Reuso das ações Inc 2 já publicadas:

| Ação | Uso em SC-CML-R |
|------|-----------------|
| `device.read` / `device.create` / `device.update` | Cadastro lab nó IOS-XE (e metadados) |
| `device.validate` | Probe RO SSH / fluxo validate |
| `device.host_identity.confirm` | Fingerprint SSH (nó) / TLS se aplicável |
| `credential.create` / `read` / `rotate` / `revoke` | Alias RO no OpenBao (metadados; nunca valor) |
| `destination.read` / `destination.manage` | Allowlist proposta; manage só pós decisão nomeada de apply |

| Ação hipotética | admin | gestor | engenheiro | noc | leitor |
|-----------------|:-----:|:------:|:----------:|:---:|:------:|
| (nenhuma nova) | — | — | — | — | — |

---

## Regras (não são células)

| Regra | Origem |
|-------|--------|
| Sem `automation.plan.execute` / approve / launch AWX em F1 | Escopo F1 · ≠ SC-119 |
| `sod_policy` N/A (sem plano de escrita); futuros planos CML → **`strict`** | ADR-0039 |
| Controller CML ≠ device VLAN; nó IOS-XE = alvo Inc 2 | Spec 0046 US-C1 |
| Allowlist default **PROPOSED** — nunca auto-aplicada neste F1 | ADR-0020 · checklist F1 |
| Secret-bridge em memória; JWT/senha nunca em audit/API/evidência | ADR-0016 / 0019 |
| Host identity fail-closed — sem TOFU | ADR-0021 |
| Rota nova ⇒ célula na matriz **antes** do merge | Constitution / contratos |

`packages/contracts/rbac-matrix.md` só sincroniza se/quando uma wave de código publicar
contrato HTTP novo (não previsto neste W0).
