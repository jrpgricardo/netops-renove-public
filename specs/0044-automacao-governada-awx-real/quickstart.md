# Quickstart — Incremento 6 / AWX Real (somente leitura agora)

**Status**: Planejamento. Não sobe AWX, não aplica migração, não gera credencial.

---

## O que ler, nesta ordem

1. `spec.md` — visão, D-6, FR/SR/SC.
2. ADRs 0033–0036 (**propostos**) + ADRs 0029–0032 (**já aprovados**).
3. `plan.md` — pacotes W0–W4-AwxReal.
4. `data-model.md` — o que muda no PG (sem aplicar).
5. `contracts/` — v3 aditiva à v2; matriz sem `?`.
6. `tasks.md` — T1000–T1069; código só após T1018.

---

## O que este incremento **não** pede hoje

- Ligar VM, Compose, nftables, OpenBao de lab.
- Gerar token AWX, certificado de equipamento ou senha de cliente.
- Apontar qualquer inventário a hardware.
- Commit, merge, push — salvo pedido explícito do PM.

---

## Como o fluxo já funciona (Corte B)

```
plano aprovado
  → RBAC + segregação
  → janela
  → pré-check (playbook, allowlist, backup, limite vendor)
  → secret-bridge (OpenBao, memória)
  → POST /api/v2/job_templates/{id}/launch/
  → callback mTLS+claim
  → pós-check / parcial / rollback catalogado
```

O mock mora nos **testes**. O cliente de produção já é HTTP Tower. W1–W3 ligam esse cliente
a um AWX de laboratório e acrescentam drift + `lab_class`.

---

## Depois que D-6 e T1018 existirem

Mac: unidade, contrato, lint, types, `gitleaks`.
VM (só com confirmação): Compose `awx-lab`, simuladores, E2E.

Antes de qualquer comando dependente da VM, o agente deve escrever:

> Ação necessária: ligue a VM Linux e confirme quando estiver pronta.

---

## Segredos

Nenhum valor de exemplo neste arquivo. Testes futuros usam geradores efêmeros
(`apps/web/tests/support/secrets.ts`). Exceção de leitura continua só nas bridges
nomeadas (ADR-0016 / ADR-0035).
