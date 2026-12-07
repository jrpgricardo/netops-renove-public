# Plano futuro — Corte C / W4-C · sessão SC-134 (escrita RouterOS VLAN)

**Data**: 2026-09-18 · **Tipo**: planejamento / roteiro operacional  
**Incremento**: `specs/0045-piloto-lab-routeros-vlan`  
**Gate**: **SC-134** (3 idas verdes + 1 rollback) — **≠ SC-134-R**  
**Status**: **Autorizado pela Política de Autonomia de Laboratório** — executável na RB5009 lab
com guardas: allowlist **independente** `.82`+`.81` (`/32:443`), callback `.81`:3443, playbook
**HW**, WRITE (origem só `.81`), backup, janela, sessão T1265, 3+1, evidência, cleanup.  
**T1265 código feito**; **T1261** aberta para execução lab. Esta atualização de política **não**
aplica I/O WRITE por si só.

> **Escopo**: roteiro para sessão futura.  
> **Fora de escopo agora**: apply nftables, I/O RB5009, WRITE, launches AWX-HW, versionar IP/target.

**Prep já no repositório (somente leitura / gated):**

- Worker GET transitório: `apps/worker/netops_worker/devices/routeros_vlan_live.py` · rota `POST /v3/routeros/vlan-live-precheck`
- Gate web: `apps/web/lib/automacao/routeros-vlan-live-precheck.ts` (`livePrecheckAutorizado` = env `1` **e** `sc134_write_authorized`)
- Pré-check execute: ramo estrutural ativo; ramo live **parcial** — wiring T1257 (`secret-bridge` + `clienteVlanLivePrecheckMtls`) pendente de sessão
- Runbooks: `docs/runbooks/checklist-sessao-sc-134.md`, `docs/runbooks/routeros-credencial-write-manual.md`,
  `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md`, `docs/runbooks/sc134-abortos-p2-checklist.md`,
  `docs/runbooks/sc134-backup-offline-TEMPLATE.md`, `docs/runbooks/sc134-papeis-nomes-TEMPLATE.md`
- Encerramento: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md` · evidência
  `docs/ops/evidence/piloto-routeros-encerramento-TEMPLATE.md`
- Roadmap: `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md` · prep W4-C: `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`

---

## 0. VMs (declaração para a sessão futura — não executar agora)

```text
VMs autorizadas (SC-134 escrita):
  lab-a (.82) — web, OpenBao, secret-bridge, worker (GET pré/pós-check RO)
  netops-e2e-lab (.81) — AWX Lab; ÚNICO iniciador de escrita HTTPS na RB5009

VMs proibidas:
  netops-integration (.80), lab-b (.83), netops-services (.84),
  netops-cml-free (.85), netops-fortigate-lab (.86), produção

Allowlist: INDEPENDENTE /32:443 em .82 E .81 + callback .81→web:3443
RO origem box: só .82 · WRITE origem box: só .81
Playbook: variante HW (novo content_hash); nunca simulador HTTP:8490
Target/IP: nunca git / inventário estático / log / evidência / UI pública
```

---

## 1. Pré-condições duras (fail-closed global)

| # | Condição | Evidência / artefato |
|---|----------|----------------------|
| P0 | **SC-134-R** verde (AC-B01…AC-B08) | `docs/ops/evidence/` — leitura 2026-09-18; RO retida (**D-B-09 A**) |
| P1 | Sessão escrita — D-C-01 **Autorizado (lab)** / Autonomia de Laboratório | Checklist SC-134 §1 |
| P2 | **Janela UTC** + **backup offline** + operador(es) (**D-C-07 lab**) | Registro / evidência |
| P3 | Credencial **WRITE** separada (**D-C-04 lab**) — origem só `.81` (**T1258**) | Runbook WRITE |
| P4 | Playbook **HW** + hash novo (**D-C-06 lab**) — ≠ sim HTTP:8490 | **T1271** |
| P5 | Allowlist dual `.82`+`.81` `/32:443` + callback `.81` (**D-C-02 lab**) + trap | `sc134-allowlist-dual-vm-proposta.md` |
| P6 | Sessão T1265 API **após** pré-voo e **antes** do 1º launch | Gate código já feito |

**Parada mandatória**: execute AWX write HW sem P0–P6 → abortar (D-C-08 / P2).

**Gate server-side (T1265 — código feito):** HW sem sessão → `409 sessao_escrita_nao_autorizada`; simulador OK.
---

## 2. Decisões D-C — arquitetura dual-VM + Autonomia de Laboratório

| ID | Tema | Estado | O que fixa | Pendente operacional |
|----|------|--------|------------|----------------------|
| **D-C-01** | Auth sessão escrita | **Autorizado (lab)** | ≠ SC-134-R; sessão server-side | Criar sessão T1265 |
| **D-C-02** | Allowlist | **Autorizado (lab)** | dual `/32:443` + callback + trap | Apply na sessão |
| **D-C-03** | VMs | **Autorizado (lab)** | `.82` RO / `.81` AWX | Declarar na tarefa |
| **D-C-04** | Alias WRITE | **Autorizado (lab)** | origem `.81` | T1258 |
| **D-C-05** | GETs | **A** | Worker `.82` transitório | T1257 |
| **D-C-06** | Playbooks HW | **Autorizado (lab)** | T1271 YAML no git | Homologar catálogo |
| **D-C-07** | Janela / backup / operadores | **Autorizado (lab)** | evidência | Preencher registro |
| **D-C-08** | Abortos | **A** | P2 | — |
| **T1265** | Gate 409 HW | **código feito** | Sessão na execução | prep runbook |

**SC-134 lab executável** quando P0–P6 verdes (Autonomia de Laboratório + guardas).
---

## 3. Implementação futura — T1257 (wire live precheck no execute)

**Objetivo**: quando P1+P2 satisfeitos **e** PM autorizar wave de código na sessão, completar **T1257** sem alterar default OFF.

### 3.1 Sequência técnica (ordem sugerida)

1. **Confirmar gates** — testes unitários existentes (`automacao-routeros-vlan-live-precheck.spec.ts`, worker `test_routeros_vlan_live.py`) verdes na VM dev.
2. **Implementar cliente mTLS** web → worker (`clienteVlanLivePrecheckMtls`) se ainda stubbed; reutilizar padrão secret-bridge / claim `device.validate` (contrato delta § Worker).
3. **Injetar `livePrecheck`** em `labCtx` no caminho `POST .../planos/{id}/executar` **somente** quando `livePrecheckAutorizado(env, sessao)` — espelhar ramo já esboçado em `apps/web/lib/automacao/precheck.ts` (fase `pre`).
4. **Pós-check live** (`phase: post`) após callback AWX success — mesmo runner, params do plano; falha → **não** contar ida verde; orientar rollback humano (**D-7-07**).
5. **Env** `NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK=1` — **somente** na instalação da sessão (.82/.81), **nunca** default em `.env` versionado; remover ou `0` no trap pós-sessão.
6. **Credencial** na sonda GET: RO/leitura conforme D-C-05 até política PM para WRITE no launch; launch AWX usa WRITE via secret-bridge (**D-7-06** / ADR-0038 emenda `https_basic`).

### 3.2 O que **não** fazer na mesma entrega que T1257

- Não abrir limites de vendor write sem sessão SC-134 concluída ou aborto documentado.
- Não persistir bridge/port/vlan em discovery (`routeros-vlan-inventory-eval.ts` permanece no-op para persistência).
- Não criar rota REST pública de precheck (delta 0045 proíbe preferência por rota nova).

### 3.3 Gates pós-implementação (antes de 1º launch HW)

| Gate | Comando / evidência |
|------|---------------------|
| Tipos / lint / unit (fatia) | `pnpm --filter web typecheck`, `lint`, testes `routeros*vlan*live*` |
| Worker | `apps/worker/gates.sh` (módulo `routeros_vlan_live`) |
| Contrato | `pnpm --filter web test:contract` se tocar execute |
| Integração | Incluído no fechamento `coverage:gate` na VM adequada — **só após confirmação PM para Docker/Testcontainers** |
| gitleaks | `gitleaks dir . --no-banner` |

---

## 4. Pré-check e pós-check live — critérios fail-closed e códigos

Alinhamento: **ADR-0038**, `contrato-tecnico-routeros-vlan.md`, `contracts/api-automacao-governada-v3-routeros-delta.md`, implementação `routeros_vlan_live.avaliar_inventario`.

### 4.1 Regras gerais

- Qualquer falha na sonda GET → **execute negado** (fail-closed); sem merge silencioso de VLAN.
- Resposta canônica `{ error, code }` no execute; summary sanitizado (`bridge`, `vlan_id`, flags booleanos — **sem** dump REST).
- Faixa **vlan_id** lab: **3000–3010** (**D-7-10**).
- Fase **`pre`**: validar topologia antes do launch; idempotência permitida (mesmo tagged/untagged → ok).
- Fase **`post`**: estado do equipamento **deve** refletir `state` present/absent e listas tagged/untagged do plano.

### 4.2 Tabela de códigos (pré/pós live e estrutural)

| code | Fase típica | Quando (equipamento / schema) |
|------|-------------|--------------------------------|
| `parametro_invalido_lab_routeros_vlan` | pre | Schema inválido (bridge vazio, state, tagged ausente em present, name obrigatório, etc.) |
| `routeros_vlan_id_invalido` | pre | ID ∉ 3000–3010 |
| `routeros_bridge_ausente` | pre | Bridge não listada em GET bridge |
| `routeros_interface_ausente` | pre | Interface tagged/untagged não aparece como porta da bridge |
| `interface_fora_da_bridge` | pre | Interface existe em **outra** bridge |
| `routeros_vlan_conflito` | pre | Entrada VLAN existe com tagged/untagged **diferentes** (não idempotente); absent incompatible |
| `nome_colisao` | pre | `name`/comment colide com outro vlan-id na mesma bridge |
| `bridge_vlan_ambigua` | pre/post | Mais de uma entrada VLAN para mesmo bridge+vlan_id |
| `routeros_acesso_admin_falhou` | pre/post | REST/auth/TLS/timeout; runner ausente quando live autorizado |
| `routeros_host_identity_divergente` | pre | Fingerprint TLS ≠ confirmado no device |
| `pos_checagem_divergente_routeros_vlan` | post | Após ida: VLAN ausente/extra ou tagged/untagged ≠ plano |

Códigos UX (gate fechado, **sem** emitir no execute até wiring): `sessao_escrita_nao_autorizada`, `live_precheck_inativo`, `live_precheck_skipped_until_sc134`, `sc134r_pre_requisito_ausente`, `credencial_write_ausente`, `precheck_bloqueado`, `p2_1`…`p2_8` — ver `erros-ui.ts` e contrato delta.

### 4.3 Pré-check **estrutural** (default hoje)

Enquanto live **não** autorizado: `validateRouterOsVlanPlanParameters` + slugs homologados; metadado `live_precheck: skipped_until_sc134` no precheckResult — comportamento simulador/lab **inalterado**.

---

## 5. Sessão operacional SC-134 — ponteiros (checklists / runbooks)

| Ordem | Documento | Uso na sessão futura |
|-------|-----------|----------------------|
| 1 | `docs/runbooks/checklist-sessao-sc-134.md` | Checklist mestre 3+1, VMs, allowlist trap, abortos |
| 2 | `docs/runbooks/routeros-credencial-write-manual.md` | WRITE offline + cadastro UI (pós P1) |
| 3 | `docs/runbooks/awx-lab-catalogo-routeros-vlan.md` | Launches, binding, hashes |
| 4 | `docs/runbooks/fase-b-leitura-rb5009.md` | Referência RO / o que **não** repetir na escrita |
| 5 | `specs/0045-piloto-lab-routeros-vlan/quickstart.md` | Fase P2 escrita + abortos |
| 6 | `docs/ops/evidence/sc134-escrita-lab-TEMPLATE.md` | Evidência sanitizada pós-sessão |
| 7 | `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md` | **Depois** de SC-134 verde ou aborto |

Checklist de planejamento spec (stub): `specs/0045-piloto-lab-routeros-vlan/checklists/fase-c-escrita.md`.

Meta numérica: **D-7-04** — 3 idas verdes + 1 rollback; **SC-134-R não conta**.

---

## 6. Artefatos a atualizar quando o PM autorizar a sessão (não neste diff)

Atualizar **somente** após registro explícito de auth escrita + janela (parada obrigatória se escopo material):

| Artefato | Ação esperada |
|----------|----------------|
| `specs/0045-piloto-lab-routeros-vlan/tasks.md` | Marcar T1257/T1258/T1261; datas e VM de evidência |
| `specs/0045-piloto-lab-routeros-vlan/checklists/fase-c-escrita.md` | Marcar itens operacionais (não letras D-C) |
| `docs/backlog.md` | B-031 próximo marco; B-037 encerramento após SC-134 |
| `docs/ops/evidence/sc134-escrita-lab-*.md` | Preencher template sanitizado |
| `contracts/api-automacao-governada-v3-routeros-delta.md` | Se códigos UI forem promovidos ao OpenAPI (**T1262**) |
| `contracts/permission-matrix.md` | Só se surgir rota nova (improvável — preferência embutir execute) |
| **ADR-0037 / ADR-0038** | Emenda ADR-0038 (gate server-side) **já registrada** 2026-09-18 sob aprovação PM; novas emendas materiais só com nova decisão PM |

---

## 7. Sequência operacional proposta (sessão PM — resumo)

**Pré-condição**: D-C autorizados no lab (Autonomia de Laboratório). Guardas P0–P6.
T1265 código feito; T1271 YAML no git.

1. Gate técnico: P0…P2 + checklist §1–2 (papéis/janela/backup na evidência).
2. Credencial WRITE (D-C-04; origem só `.81`) + backup offline (D-C-07).
3. Playbook HW (T1271) + hashes novos — **não** sim HTTP:8490.
4. Allowlist dual apply (D-C-02 lab) — `.82`+`.81` `/32:443` + callback; trap sucesso/falha/interrupt.
5. Sessão API T1265 **após** pré-voo → plano → aprovação RBAC → pré-check worker `.82`.
6. Launch AWX **`.81`** ida → callback → pós-check `.82` → contagem ida se verde.
7. Repetir até 3 idas; 1× rollback HW catalogado.
8. Evidência SC-134; desligar env live; trap dual+callback; **não** revogar RO (D-B-09) até **B-037**.

---

## 8. Riscos e mitigações (sessão futura)

| Risco | Mitigação |
|-------|-----------|
| Confundir SC-134-R com SC-134 | Banner UX + checklist; meta 3+1 só escrita |
| Live ON sem sessão | Default OFF + `sessao_escrita_nao_autorizada` |
| Segredo em git | Template evidência + gitleaks |
| Allowlist esquecida | D-C-02 trap dual `.82`+`.81` + callback; encerramento E1 |
| Drift / reuso playbook sim | D-C-06 revisada + T1271; abort `awx_drift` |

---

## 9. Relação com outros planos

- Encerramento piloto: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md` (**após** SC-134 ou aborto).
- Pilotos CML/Forti: `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md` — **não** paralelizar com sessão WRITE pesada.
- RCA E2E / UX SC-134 (prep): `docs/reports/2026-09-18-rca-api-health-e2e-3100.md`, `automacao-sc134-ux.spec.ts`.

---

**Documento**: planejamento only · **Commit**: não solicitado · **Código / env / firewall / RB5009**: intocados por este artefato.
