# API delta — Automação governada v3 + RouterOS VLAN lab

**Status**: Planejamento (W0) · **Data**: 2026-09-15  
**Base**: `specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml`  
**D-7-09**: pré-check na web **e** no playbook — embutido no execute (sem rota nova).

Este documento **não** republica o OpenAPI completo. Declara apenas o delta semântico
do piloto RouterOS. Quebra de contrato exige bump coordenado + matriz.

---

## Sem rotas novas (base aprovada)

Pré-check tipado RouterOS estende `POST .../planos/{id}/executar` (fail-closed na web
antes do launch) + asserts no playbook. O contrato HTTP permanece o v3.

### Novos códigos de erro (corpo `{ error, code }`)

| code | HTTP típico | Quando |
|------|-------------|--------|
| `routeros_acesso_admin_falhou` | 409 | REST/auth insuficiente |
| `routeros_interface_ausente` | 409 | iface tagged/untagged ausente |
| `routeros_bridge_ausente` | 409 | bridge ausente |
| `interface_fora_da_bridge` | 409 | iface não pertence à bridge |
| `routeros_vlan_id_invalido` | 422/409 | ID fora de **3000–3010** |
| `parametro_invalido_lab_routeros_vlan` | 422 | schema bridge-vlan inválido |
| `routeros_vlan_conflito` | 409 | colisão não idempotente |
| `nome_colisao` / `bridge_vlan_ambigua` | 409 | conflito de nome / ambiguidade |
| `routeros_host_identity_divergente` | 409 | fingerprint TLS |
| `pos_checagem_divergente_routeros_vlan` | 409 | pós-check bridge/VLAN ≠ esperado (playbook ou live pós-ida) |
| `sessao_escrita_nao_autorizada` | 409 | **T1265**: execute/rollback HW sem sessão SC-134 ativa |
| `lab_baseline_ausente` | 409 | **T1285**: baseline `bridge-lab`/`ether2` ausente no probe RO pré-sessão |
| `rollback_automatico_hw_proibido` | 409 | **T1283**: auto-rollback recusado em alvo HW (só simulador) |

Códigos herdados continuam válidos (`fora_do_piloto`, `alvo_nao_laboratorio`, …).

**T1262 (2026-09-19):** códigos acima passam a ser **canônicos do servidor** (não só UI)
e constam do enum `ErrorCode` em `api-automacao-governada-v3.yaml` (incl. `pos_checagem_divergente_routeros_vlan`).
`POST /api/automacao/sc134-write-sessions` declara **409** (ex.: `lab_baseline_ausente`).
Aliases `p2_1`…`p2_10` / `credencial_write_ausente` / `live_precheck_*` permanecem
**somente UI/runbook** até emitidos pelo execute — ver tabela UX abaixo.

**Aprovação lab RouterOS (ADR-0039 opção C)** — implementado (T1266–T1270):

- Campo de resposta/leitura de plano: `sod_policy` ∈ `{ lab_rbac, strict }` (**read-only**
  para o cliente; **nunca** no body de create/update — schema create `.strict()`).
- `lab_rbac`: mesmo ator pode approve/execute se RBAC permitir; SoD de pessoas desligado.
- `strict`: códigos `auto_aprovacao_negada` / `segregacao_funcoes` permanecem.
- Servidor seta `sod_policy` na criação (`resolverSodPolicy`); imutável no plano.

**UX operacional SC-134 (somente UI / runbook — sem rota nova)** — mensagens em
`apps/web/lib/automacao/erros-ui.ts` para estados antes da auth de sessão escrita:

| code (UI) | Uso |
|-----------|-----|
| `sessao_escrita_nao_autorizada` | **T1265**: HTTP **409** em execute/rollback HW RouterOS VLAN sem sessão `automation_sc134_write_session` ativa; simulador `sim-routeros-vlan` OK |
| `live_precheck_inativo` / `live_precheck_skipped_until_sc134` | Pré-check estrutural vs live omitido |
| `sc134r_pre_requisito_ausente` | P2-7 — leitura não verde |
| `credencial_write_ausente` | Orientação WRITE manual (≠ `credencial_ausente` RO) |
| `precheck_bloqueado` | Conflitos/guardas antes do execute |
| `p2_1` … `p2_8` | Abortos mandatórios (checklist SC-134); alias `p2-N` na UI |

Não persistir esses códigos em auditoria até existirem no execute; reutilizar códigos
canônicos (`backup_ausente`, `fora_da_janela`, …) quando o servidor já os emite.

**Pré/pós-checagem live (W4-C / D-C-05 A)** — os códigos `routeros_bridge_ausente`,
`routeros_interface_ausente`, `interface_fora_da_bridge`, `routeros_vlan_conflito`,
`nome_colisao`, `bridge_vlan_ambigua`, `routeros_acesso_admin_falhou`,
`routeros_host_identity_divergente` e `pos_checagem_divergente_routeros_vlan` também
podem originar da sonda GET transitória (equipamento real), não só do pré-check
estrutural na web. Resposta continua `{ error, code }` no execute; sem persistir
bridge/port/vlan em inventário ou discovery.

### `lab_class` enum (binding)

Acrescentar **`lab_routeros_vlan`** (D-7-02).  
Opcional: `simulador_routeros_vlan` (D-7-03 **B** — não bloqueia piloto HW).

### `vendor` / `command_class` em limites

Permitir `routeros` + `vlan` no schema de `PUT /limites-escrita` (ADR-0038).

### Schema de parâmetros (execute / plano)

Bridge-vlan (D-7-05 **B**): `bridge`, `vlan_id` ∈ 3000–3010, `tagged`/`untagged`,
`state`, `name` (quando present). Ver `contrato-tecnico-routeros-vlan.md`.

### Matching NL determinístico (T1230) — sem rota nova

`POST /api/automacao/planos` continua a aceitar `intencao` + `dispositivo_id`.  
Quando `device.platform_id` normaliza para `routeros` **e** a intenção sinaliza VLAN,
o pipeline preenche `plan_structured.parameters` tipados (sem LLM).  
Ambiguidade / schema / faixa → conflito bloqueante + auditoria
`automation.plan.conflict_detected` com `params.reason` = código canônico
(`bridge_vlan_ambigua`, `parametro_invalido_lab_routeros_vlan`,
`routeros_vlan_id_invalido`, …). Matriz RBAC **inalterada**.

---

## Rota dedicada de pré-check — **não** preferida

```http
POST /api/automacao/precheck/routeros-vlan
```

**Proibida** sem célula na permission-matrix. Preferência aprovada: **não** criar;
embutir no pré-check de execute (D-7-09).

---

## Worker — live precheck bridge/port/VLAN (GET-only, transiente)

Fronteira **worker** (mTLS + claim), **não** rota pública v3 da web:

```http
POST /v3/routeros/vlan-live-precheck
```

| Aspecto | Contrato |
|---------|----------|
| Claim interna | `device.validate` (reuso — somente GET REST no equipamento) |
| Persistência | **Nenhuma** em `device` / discovery / inventário (D-C-05 **A**) |
| Gate operacional | **OFF** por padrão; live só com env **e** sessão SC-134 server-side (D-C-01 Autorizado lab / Autonomia de Laboratório) |
| Escopo credencial | Credencial **RO/leitura** até gate escrita; **não** criar credencial WRITE nesta wave |
| Fases | `pre` (antes do launch) e `post` (assert pós-ida); corpo tipado no worker |
| Falhas | Mesmos `code` canônicos acima; HTTP 409 típico para divergência de equipamento |

### Gate server-side execute (**T1265** — código implementado)

D-C-01 **Autorizado (lab)** pela Política de Autonomia de Laboratório — sessão server-side
obrigatória no hardware. Modelo: tabela
`automation_sc134_write_session` + rotas `/api/automacao/sc134-write-sessions*`
(reuso `automation.window.*`).

- RouterOS VLAN em **hardware** (`lab_routeros_vlan` ∧ `inventory_name` ≠ `sim-routeros-vlan`)
  sem sessão ativa → **`409` / `sessao_escrita_nao_autorizada`** (execute e rollback).
- **Simulador** AWX Lab (`sim-routeros-vlan`) continua permitido sem sessão.
- Sessão é **server-side** (nunca cookie/header/env).
- **B-044 (2026-09-25):** `POST .../sc134-write-sessions` exige `device_id` (UUID);
  `carregarSessaoEscritaAtiva` só casa `device_id` exato — sessão histórica com
  `device_id` nulo **não** autoriza execute/rollback HW (fail-closed; sem reescrever linhas).

A web orquestra a chamada ao worker **dentro** do fluxo de execute (sem permissão RBAC nova).
Auditoria: `automation.sc134_write_session.created|revoked` e
`automation.execution.denied` com `reason=sessao_escrita_nao_autorizada`.

---

## Callback AWX

Inalterado (mTLS + claim). Sem `org_id` confiável no corpo.
