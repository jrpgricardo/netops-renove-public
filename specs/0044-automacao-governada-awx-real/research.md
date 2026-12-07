# Research — Incremento 6 / AWX Real (laboratório)

**Data**: 2026-09-13 · **Status**: Fase 0 · somente leitura do Corte B + ADRs

Subagentes: arquitetura AWX, segurança/segredos/RBAC, operação/UX/testes/backlog.

---

## Achados do Corte B (o que já existe)

Launch na web: `executePlan` → `runPrecheck` → `tentarLaunchAwx` → `criarClienteAwx`.
Callback: `verifyServiceIdentity` + claim → `aplicarCallbackAwx`.
Secret-bridge: `resolverSegredoParaLaunch` (RBAC `automation.plan.execute`, OpenBao,
`automation.secret_access`).
Cliente real **já** usa `AWX_BASE_URL` + `AWX_TOKEN` e Tower `/api/v2/job_templates/{id}/launch/`.
Testes substituem o HTTP por servidor em memória. **Nenhum** Compose tem serviço AWX.
Worker: `test_no_automation_awx.py` impede import/env/tabelas.

Piloto vendor/classe congelado: `cisco_ios_xe`/`vlan`, `fortios`/`firewall_policy`.
Rollback: campo do playbook (D-5-B-04 **C**). Janela: 409 + exceção rollback automático.
Timeout 30 min / evidência 90 dias.

UX (`planos-ui.tsx`): quatro olhos, executor ≠ solicitante, rollback humano só em
`pos_checagem_falhou`, sem token na tela.

---

## Gaps para AWX real (sem produção)

1. Instância dedicada + pin de versão + rede isolada.
2. Project/job templates alinhados 1:1 ao catálogo, com hash.
3. Inventário estático de simuladores; recusa de alvo não-lab.
4. Playbooks Ansible que consomem `credential_injection` sem persistir o valor.
5. Callback emitido pelo **serviço AWX** (cert + claim), com idempotência.
6. Simulador IOS-XE VLAN (FortiOS já tem processo em `servidor_fortios.py`).
7. Allowlist de host **temporária de lab** (não a de produção).
8. Runbooks e evidência de piloto.

---

## Decisões já fechadas (não reabrir)

D-5-B-01…10, ADRs 0028–0032. Em especial: OpenBao SoT; worker fora; AWX dedicado;
callback mTLS; rollback conforme playbook; piloto de dois pares vendor/classe.

---

## Decisões novas (D-6)

Ver tabela na spec. Propostas enviesadas para **menor blast radius**: só simuladores,
Compose separado, NetOps como SoT, token no OpenBao, pin de versão.

---

## Backlog que **não** viaja neste incremento

- **B-017 / W5-Inc41**: `netops_owner` SUPERUSER — T781 + PM.
- **W6-Inc41**: bridge de dados.
- **B-013**: trilha org sem env.
- **T639**: DPA LLM.
- B-020–022, T634–636, tickets, vendors extra.

Acompanham a entrega: B-026 (enum OpenAPI), item novo **B-029** (hardware real adiados).

---

## Referências de código

```
apps/web/lib/automacao/awx-client.ts
apps/web/lib/automacao/awx-launch.ts
apps/web/lib/automacao/execute.ts
apps/web/lib/automacao/awx-secret-bridge.ts
apps/web/lib/automacao/executions.ts
apps/web/lib/automacao/precheck.ts
apps/web/app/api/internal/automacao/awx/callback/route.ts
db/migrations/0038_automacao_corte_b_modelo.sql
apps/worker/tests/test_no_automation_awx.py
deploy/compose/tests/simuladores/devices/servidor_fortios.py
```
