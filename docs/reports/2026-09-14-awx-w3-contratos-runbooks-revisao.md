# Revisão somente-leitura — contratos / RBAC / runbooks AWX W3

**Data:** 2026-09-14  
**Escopo:** specs/0044 contracts vs App Router; packages/contracts parity; runbooks `awx-lab-*`; checklist compose; rastreabilidade.  
**Não alterado:** `apps/`. **Sem commit.**

---

## 1. Contratos (OpenAPI v3) × implementação

| Rota | Contrato | Permissão / auth | App Router | Veredito |
|------|----------|------------------|------------|----------|
| `GET /api/automacao/awx/saude` | v3 | `automation.awx.health.read` | `awx/saude/route.ts` | Alinhado |
| `POST .../playbooks/{id}/homologar` | v3 (`content_hash` SHA-256) | `automation.catalog.publish` | `.../homologar/route.ts` + `publish-playbook.ts` | Alinhado |
| `GET .../playbooks/{id}/alinhamento` | v3 | `automation.catalog.align.read` | `.../alinhamento/route.ts` | Alinhado |
| `GET|PUT /api/automacao/inventario-lab` | v3 | `binding.read` / `binding.manage` | `inventario-lab/route.ts` | Alinhado |
| `POST .../planos/{id}/executar` | v3 (herda v2 + lab/drift) | `automation.plan.execute` | `planos/[id]/executar` + `execute.ts` (`alvo_nao_laboratorio`, `awx_drift`) | Alinhado |
| `POST /api/internal/automacao/awx/callback` | v2 + republicado v3 | mTLS+claim; sem cookie | `internal/.../callback/route.ts` | Alinhado |

### Divergências / lacunas de documentação

1. **`permission-matrix.md` (0044) — tabela rota×papel omite `POST .../homologar`.** OpenAPI e código existem; regra D-6-07 cita homologar, mas a linha de rota falta (só `POST .../playbooks` herdado). Risco: leitor trata homologar como rota sem célula.
2. **Texto de `automation.awx.health.read`** em matriz 0044 e `packages/contracts/rbac-matrix.md` diz “saúde/**alinhamento**”; alinhamento de playbook usa `automation.catalog.align.read`. Ambiguidade de wording (células de papel estão corretas nas rotas).
3. **Nota stale** em `permission-matrix.md`: “`packages/contracts/rbac-matrix.md` só sincroniza depois de T1018” — Incremento 6 já está em `packages/contracts` (`index.ts` + `rbac-matrix.md`).
4. **Teste de contrato** (`automacao-awx-real-contract.spec.ts`) exige existência do arquivo homologar e menção no YAML, mas o caso “parser encontra rotas novas” **não** asserta `/homologar` em `rotas.keys()`.

---

## 2. RBAC packages parity (AWX real)

- Ações novas presentes em `packages/contracts/index.ts` e células em `rbac-matrix.md` (Inc 6):  
  `awx.health.read`, `catalog.align.read`, `inventory.binding.read|manage` — papéis batem com matriz 0044.
- `automation.catalog.publish` / `plan.execute` herdados do Inc 5 — corretos para homologar/executar.
- Paridade rota↔matriz Inc 6 coberta por `tests/contract/automacao-awx-real-contract.spec.ts` (não por `route-permission-parity-3`, que é só Inc 3A).

**Divergência leve:** descrição “saúde/alinhamento” no markdown publicado (item 2 acima).

---

## 3. Runbooks `docs/runbooks/awx-lab-*.md` × as-built W3

| As-built (gates/checklist) | Runbooks atuais |
|----------------------------|-----------------|
| Overlays `docker-compose.awx-w3-validation.yml` + `awx-lab-w3-validation.yml` | **Ausentes** — só `docker-compose.awx-lab.yml` |
| `STATE_DIR=/tmp/netops-awx-w3-validation` | **Ausente** |
| Tags `netops-awxw3-callback:*` + nets 246→245 | Só defaults lab `netops-awxlab-callback:*`, `172.31.253→241` |
| `COMPOSE_PROJECT_NAME=netops-awx-w3-validation` | **Ausente** |

**Conclusão:** runbooks descrevem lab “standalone”, não o stack de validação W3. Operador que seguir só runbook sobe a pilha errada / tags erradas.

**Nota operacional (script, não runbook):** `awx-lab-callback-allowlist.sh` aplica tags via env (OK para W3), mas `status`/`cleanup` echo/grep ainda hardcodam `netops-awxlab-callback` (L93/L98) — mensagem enganosa sob tags W3.

---

## 4. Checklist compose

**Sim — já tem banner as-built** (`## As-built (fonte de verdade)`, data as-built 2026-09-14): overlays, `STATE_DIR`, tags `awxw3`, subnets 244/245/246, allowlist reutilizada.

**Resíduo:** seção “proposta — obsoleta” ainda cita `STATE_DIR` com sufixo `-<timestamp>` e script allowlist W3 separado — contradiz as-built; o próprio doc avisa para não usar como receita.

---

## 5. Rastreabilidade (`trace:check`)

**Não executado** nesta revisão (evitar gate longo; escopo Mac local incerto).

Comando: `pnpm --filter web trace:check` → `vitest run tests/contract/traceability.spec.ts`.

**Conferir manualmente:**

- `INCREMENTOS` em `traceability.spec.ts` cobre só até `"5": specs/0042-...` — **não** inclui `0043` nem `0044`. `trace:check` **não** valida FR/Tarefas do AWX Real.
- Paridade contrato 0044: `tests/contract/automacao-awx-real-contract.spec.ts` (local, rápido).
- Matriz publicada: `packages/contracts/rbac-matrix.md` Inc 6 ↔ `permission-matrix.md` 0044.
- Runbooks vs checklist as-built (secção 3–4).

---

## Resumo de divergências concretas (prioridade)

1. Runbooks sem overlays W3 / STATE_DIR / tags `awxw3`.  
2. Matriz 0044 sem linha `POST .../homologar`.  
3. Wording health.read “alinhamento” vs `align.read`.  
4. Nota T1018 stale na matriz 0044.  
5. Checklist: banner OK; corpo obsoleto ainda cita timestamp/allowlist W3 separado.  
6. Allowlist `status`/`cleanup` grep hardcoded `awxlab`.  
7. `trace:check` não cobre 0043/0044.

**Sugestão de follow-up (fora desta revisão):** atualizar runbooks com ponteiro ao checklist as-built; acrescentar linha homologar na matriz; alinhar wording; opcionalmente estender `INCREMENTOS` ou documentar que 0044 fica fora do `trace:check`.
