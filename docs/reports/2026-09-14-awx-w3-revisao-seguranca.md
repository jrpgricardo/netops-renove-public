# Revisão somente-leitura — segurança W3-AwxReal (2026-09-14)

**Escopo:** código + testes existentes; **sem** alteração de apps.  
**Fontes:** passagem noturna + [Revisão segurança W3 SO](50511b03-b4c3-40f8-bae6-548e2df89808).

## Achados

| Severidade | Tema | Nota |
|------------|------|------|
| Médio (B-030) | TX/`withRequestContext` aberta durante HTTP AWX + secret-bridge | Pool preso; INSERT Opção A **invisível** ao callback até o commit (`execucao_nao_encontrada` / lock). Proposta: `docs/reports/2026-09-14-b030-proposta.md`. **Não** implementar sem PM |
| Médio (mesma família) | Double-launch sem `FOR UPDATE` no plano `aprovado` | Agravado pelo hold de TX; não é segundo item de backlog |
| Baixo | Replay por estado, não por `jti` | Terminal+mesmo status idempotente; claim válida pode reenviar até terminal |
| Baixo | SC-119 D/E skip UI rollback | Coberto por D-6-11 Tower |
| Baixo | axe `color-contrast` desabilitado | Backlog UX |
| Info | Claim A + mTLS + RLS + redact | Cobertos por testes (abaixo) |

**Críticos:** nenhum.

## Coberto por teste

- Segredos: bridge auditada; allowlist `redact.ts`; `semSegredo` + unit cliente
- Claim A: TTL 2100, `purpose=awx_callback`, aud ≠ worker, bind `execution_id`
- Callback mTLS: ação `awx.callback`; rejeita worker / `execution_id` divergente
- Replay/transição: unit `awx-callback`
- RLS 0043: `automacao-awx-real-isolation`
- 4 olhos + `automation.plan.execute`; audit na mesma TX

## Gaps

- Teste de não-bloqueio callback sob latência de launch (B-030)
- Integração explícita de replay idempotente live
- `coverage:gate` sob limiar noturno (bloqueado 2 h)
- Matriz 0044: linha `POST …/homologar` ausente na tabela rota×papel (doc) — ver `2026-09-14-awx-w3-contratos-runbooks-revisao.md`
- Runbook: apêndice W3 **já** em `awx-lab-operacao.md` (T1091)
