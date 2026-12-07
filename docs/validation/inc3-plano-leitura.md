# Plano somente-leitura — Incremento 3: Reconciliação com Nautobot

**Data:** 2026-09-01 (decisões PM 2026-09-01)  
**Status:** proposta para spec — **sem código, tasks, ADRs ou commits**

---

## Decisões aprovadas (PM)

| Tema | Decisão |
|---|---|
| **3A (escopo inicial)** | Sincronização e reconciliação **somente de dispositivos** + metadados mínimos (site, plataforma, tags, status). |
| **3B (futuro)** | Interfaces, IPAM e relacionamentos — incremento separado. |
| **Auditoria** | **Um evento de lote** por execução de sync + eventos **individuais** apenas para conflitos, promoções e falhas. |
| **Match automático** | **Serial** = chave primária de match automático. **IP + site** gera **candidato** e exige **confirmação humana**. |
| **Nautobot** | Permanece **fonte canônica** de inventário estrutural. **Sem escrita** no Nautobot no 3A. |

---

## 1. Visão e source of truth

| Domínio | Fonte canônica |
|---|---|
| Inventário estrutural (dispositivos, site, plataforma, status) | **Nautobot** |
| Validação, credencial, allowlist, vereditos | **NetOps** |
| Vínculo | `nautobot_external_id` + `environment_id` |

Incremento 2 deixou ganchos: `origin=manual`, `inventory_state=pending_reconciliation`, rotas sync/promote ausentes (Cenário 6).

---

## 2. Escopo 3A

### Sync read-only

- `POST /api/connectors/{id}/sync` — web orquestra, worker GET paginado, upsert transacional.
- Upsert idempotente por `nautobot_external_id`.
- Dispositivos importados: `origin=nautobot_import`.

### Promoção e reconciliação

- `POST /api/devices/{id}/promote` — confirmação explícita; Nautobot vence em conflito estrutural.
- Match automático só por **serial**; IP+site → fila de candidatos para operador.
- **Não** altera `validation_state` automaticamente (ADR-0021).

### Fora do 3A

- Escrita Nautobot, interfaces, IPAM, relacionamentos (3B).

---

## 3. Auditoria (modelo aprovado)

| Evento | Granularidade |
|---|---|
| `connector.sync.start` / `finish` | **Lote** (resumo: importados, vinculados, conflitos, erros) |
| `device.import` | Por dispositivo importado (opcional no resumo) |
| `sync.conflict.detected` | **Individual** |
| `device.reconcile` / promoção | **Individual** |
| Falhas de sync/reconcile | **Individual** |

Fail-closed: falha ao gravar trilha reverte a mutação afetada.

---

## 4. Segurança e permissões (proposta)

- RLS em `sync_run`, `sync_item`, conflitos — par org/ambiente.
- Secret-bridge existente (ADR-0016) — sem terceiro caminho de leitura.
- Permissões: `connector.sync`, `sync.read`, `device.reconcile`.

---

## 5. UX (proposta)

- Expor `inventory_state` e `origin` na listagem.
- Conflito: canônico (Nautobot) vs local — somente leitura estrutural após reconciliação.
- Relatório pós-sync: importados, vinculados, conflitos, candidatos IP+site.

---

## 6. Critérios de aceite 3A

1. Sync read-only de dispositivos sem duplicar por `nautobot_external_id`.
2. Match automático só por serial; IP+site exige confirmação.
3. Promoção auditada individualmente; sync auditado em lote + falhas individuais.
4. Sem escrita Nautobot.
5. Isolamento org/ambiente comprovado por testes.
6. Rotas sync/promote existem com contrato + RBAC.

---

## 7. Dependências

- Incremento 2 mergeado; gates VM verdes.
- Nautobot lab read-only + allowlist.
- ADR material Inc 3 (pendente aprovação formal).
- SC-004 piloto — independente.

---

## 8. Decisões ainda abertas

1. Aprovar spec/plan/tasks Inc 3 antes de implementar.
2. ADR-0016: incluir `purpose=sync` no bridge existente ou ADR nova?
3. Sync agendado vs somente sob demanda no 3A?
4. Reversão de promoção — volta a `pending_reconciliation`?
5. Prioridade relativa vs merge Inc 2 e piloto SC-004.
6. B-016 (`netops_owner`) antes dos gates de isolamento Inc 3?

**Nota:** B-005 (backlog) = redirect pós-login, não Nautobot.
