# Plano final Corte B — pós D-5-B (2026-09-11)

**Para aprovação do PM Ricardo.**  
Sem implementação de código Corte B · sem AWX/Compose · sem merge/push · sem W5-Inc41.

---

## 1. Decisões incorporadas

| ID | Decisão |
|----|---------|
| D-5-B-01 | **A** — só `gestor` / `admin_plataforma` executam |
| D-5-B-02 | **B** — executor ≠ solicitante; aprovador pode executar |
| D-5-B-03 | **A** — fora da janela → 409; exceção rollback automático pós-falha |
| D-5-B-04 | **C** — rollback conforme playbook |
| D-5-B-05 | **A** — só `admin_plataforma` publica catálogo |
| D-5-B-06 | Piloto: `cisco_ios_xe`/`vlan` · `fortios`/`firewall_policy` |
| D-5-B-07 | **A** — playbook + allowlist + backup |
| D-5-B-08 | Timeout **30 min** · retenção evidência **90 dias** |
| D-5-B-09 | **A** — AWX dedicado · callback mTLS + claim |
| D-5-B-10 | **A** — OpenBao + secret-bridge no launch |

ADRs **0029–0032**: Status **Aprovado** (2026-09-11).

---

## 2. Artefatos atualizados (working tree — sem commit)

- `specs/0043-automacao-governada-corte-b/` — spec/plan/data-model/tasks/quickstart/checklists **v1.0**
- `contracts/permission-matrix.md` — **zero `?`**
- `contracts/api-automacao-governada-v2.yaml` — status aprovado
- `docs/adr/0029`…`0032` — Aprovados
- `docs/backlog.md` — Corte B + B-025…028 + roadmap
- B-025: teste duplicado **removido**; unit 33/33 no arquivo

`packages/contracts` / `lib/rbac` **não** sincronizados (T925 após T918).

---

## 3. Matriz RBAC (resumo das rotas de escrita)

| Rota | admin | gestor | engenheiro | demais |
|------|:-----:|:------:|:----------:|:------:|
| POST catálogo | ✔ | — | — | — |
| POST executar | ✔ | ✔ | — | — (+ ≠ solicitante) |
| POST cancelar | ✔ | ✔ | — | — |
| POST rollback (humano) | ✔ | ✔ | — | — |
| PUT limites | ✔ | — | — | — |
| Callback AWX | mTLS interno | | | |

---

## 4. Pacotes e tarefas

| Pacote | Conteúdo | Status |
|--------|----------|--------|
| W0 | D-5-B + ADRs + matriz | **FEITO** (T900–T917) |
| **W5-CorteB** | Migrações, RLS, sync contratos/RBAC | **Aguarda T918** |
| **W6-CorteB** | Cliente AWX, secret-bridge, callback, fronteira worker | Bloqueado |
| **W7-CorteB** | Executar/janela/pré-pós/UI; B-027; B-028 UX | Bloqueado |
| **W8-CorteB** | Rollback, limites piloto, gates + VM | Bloqueado |

**Parada obrigatória:** `[ ] T918` — autorizar início de código W5-CorteB.

Lista completa: `specs/0043-automacao-governada-corte-b/tasks.md`.

---

## 5. Revisão de consistência

| Item | Resultado |
|------|-----------|
| D-5-B ↔ spec/plan/modelo/matriz/ADRs | Alinhado |
| Células `?` | **0** |
| Código produto Corte B | Ausente (só B-025 Corte A) |
| W5-Inc41 / T781 | Continua bloqueado |
| Sync packages/contracts | Deferido T925 (esperado) |

Correções P1 aplicadas nesta rodada: redação segregação no spec; ADR-0031 decisão definitiva; este relatório = T917.

---

## 6. O que peço agora

1. **Aprovar este plano final** (artefatos v1.0).  
2. Decidir se autoriza **commits documentais** (0043 + ADRs + backlog + B-025) — separado de T918.  
3. **T918**: autorizar ou não o início de **código** W5-CorteB (migrações/RBAC sync).  
4. Confirmar que **não** se inicia AWX/Compose/equipamento nesta autorização.

---

## 7. Explicitamente fora

Implementação AWX · firewall · volumes · credenciais · equipamentos · merge · push · W5/W6-Inc41 · LLM real.
