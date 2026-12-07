# Permission matrix — delta RouterOS VLAN lab (sobre API v3)

**Status**: Planejamento (W0) · **Data**: 2026-09-15 · **Versão**: 0.1  
**Base**: `specs/0044-automacao-governada-awx-real/contracts/permission-matrix.md`  
**Contrato**: reutiliza v3; ver `api-automacao-governada-v3-routeros-delta.md`  
**D-7 / ADRs**: ✅ aprovados — **zero permissões novas** neste piloto.

> **Negado por padrão.** Sem células novas se não houver rota nova.

---

## Permissões

Nenhuma permissão nova. Reuso integral das células v3 listadas na matriz 0044.

Pré-check embutido em `POST .../planos/{id}/executar` (D-7-09) — **sem** rota dedicada
na API web. Sonda live GET bridge/port/VLAN usa fronteira worker
`POST /v3/routeros/vlan-live-precheck` com claim **`device.validate`** (Inc 2) —
**zero permissões novas**; perfis que já validam dispositivo cobrem a sonda.

Se W3 introduzir `POST /api/automacao/precheck/routeros-vlan` (não preferido),
**obrigatório** adicionar célula antes do merge — senão a rota nasce morta.

| Ação hipotética | admin | gestor | engenheiro | noc | leitor |
|-----------------|:-----:|:------:|:----------:|:---:|:------:|
| (nenhuma nova na proposta base) | — | — | — | — | — |

---

## Regras (não são células)

| Regra | Origem |
|-------|--------|
| `sod_policy` imutável no plano; só servidor na criação | **ADR-0039** opção C |
| `lab_rbac` só se `lab_routeros_vlan` + `(routeros, vlan)` | **ADR-0039** |
| `strict` = default fail-closed (simuladores, outros vendors, produção, ambíguo) | **ADR-0039** |
| Mesmo ator create+approve+execute **somente** se `sod_policy=lab_rbac` **e** 3 permissões RBAC | **ADR-0039** / D-C-07 |
| Sem `automation.plan.execute` → outro usuário (mesmo sob `lab_rbac`) | **ADR-0039** |
| `strict`: SoD atual (`approved_by`≠`created_by`, `executed_by`≠`created_by`) | D-5-04 / D-5-B-02 |
| Auditoria `created_by` / `approved_by` / `executed_by` mesmo se iguais | **ADR-0039** |
| Janela, allowlist, pré-check, backup, limites, rollback, abortos P2 | inalterados |
| Limite `(routeros,vlan)` deny-by-default | ADR-0032 + **ADR-0038 ✅** |
| Sem `lab_class=lab_routeros_vlan` → `alvo_nao_laboratorio` | **ADR-0037 ✅** |
| Live precheck worker (`/v3/routeros/vlan-live-precheck`) | Claim `device.validate`; gate env + sessão SC-134 DB (D-C-01 Autorizado lab / Autonomia de Laboratório) |
| Execute HW RouterOS VLAN sem sessão escrita | **T1265** — `409 sessao_escrita_nao_autorizada` |
| Abrir/revogar sessão SC-134 | Reusa `automation.window.manage` (admin/gestor); leitura `automation.window.read` — **zero permissões novas** |
| Publish/homologar playbook | `automation.catalog.publish` / admin |
| UX: seletor de homologados (não UUID) | D-7-08 |

> **Código**: T1266–T1270 implementam **ADR-0039** opção C (`sod_policy` no plano;
> SoD de pessoas só se `strict`). Cliente nunca escolhe `sod_policy` (server-set, read-only).

`packages/contracts/rbac-matrix.md` só sincroniza na primeira wave que toque
contrato publicado (W1+), após autorização explícita de implementação.
