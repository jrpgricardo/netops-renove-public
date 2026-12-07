# Agente A — fase 1 offline — 2026-09-28

**Tipo:** evidência sanitizada · **Subagente:** A  
**Escopo:** `specs/*/tasks.md` com `[ ]` · cruzamento só de gaps inequívocos no tip  
**Host:** `lab-a` (`.82`) · **sem** push · **sem** cofre/`.env`/PEM/JWT/`kv get` · **sem** I/O Forti `.86` / CML / RouterOS / RB5009 / Proxmox / produção

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-28 (`date -u` → Mon Sep 28 02:58:20 UTC 2026) |
| HEAD | `1b720ff` (`1b720ff2f5d911f062017e0b9843cc0678706ba6`) · `main` |
| branch | ahead de `origin/main` **279** · working tree limpa antes deste stub · **sem** push |
| veredito | **CAMPANHA_CONTINUA** · `CHECKPOINT_AGUARDANDO_EXTERNO` · `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` |
| NOW | **vazio** |
| regra | EXTERNAL ≠ encerramento · **não** fechar T1407 · **não** alterar B-037-E3 · **não** marcar EXTERNAL como DONE · **sem** Phase artificial · **sem** editar `tasks.md` nem o formulário humano SC-FTG-W |

Pai de classificação: `docs/ops/evidence/campanha-qualidade-fase0-20260928.md` (tip daquela passagem `ba37283`, stub depois de `1c3e5e8`). Este stub relê o tip `1b720ff`. Entre a fase 0 e este HEAD só entrou documentação (`1399fb5`, `f3ca4e8`, `1b720ff`). Nenhum deles altera runtime. T783 permanece `[x]`.

`git log -15 --oneline`:

```
1b720ff docs(ops): recheck SC-FTG-W segue PENDING_RO_CREDENTIAL_RESEED
f3ca4e8 docs(ops): auditoria SC-FTG-W para em PENDING_RO_CREDENTIAL_RESEED
1399fb5 docs(ops): registrar T783 fechado em 1c3e5e8 na fase 0
46fe3cb docs(ops): fase 0 da campanha de qualidade no tip ba37283
1c3e5e8 test(auth): cobrir erro_interno quando o pool falha (T783)
ba37283 docs(0047): tirar T1422 da lista de bloqueio live no brief
eed65b5 docs(ops): Agente A reconcilia 0046/0047 no tip 3057a58
3057a58 docs(ops): E2E/axe .81 PASS pós B/C/D + checkpoint fila
cffde55 docs(ops): coverage:gate .80 PASS pós B/C/D — 81.57% stmts
588a91b docs(ops): Agente E — release readiness e backlog tip f3da8bb
7115d4f docs(ops): Agente F security review B/C/D — merge-local GO, live NO-GO
bf8f7d8 docs(ops): Agente E reconcile tip f3da8bb — T1422 DONE, NOW vazio
6d129e3 fix(ux): marcar painel F2 sem bypass e alinhar backlog T1422
f3da8bb test(fortios): hardening fail-closed SC-FTG-W (Agente B)
bf6b11d feat(ux): copy/a11y/observabilidade SC-FTG-W (Agente D)
```

---

## NOW (arquivo + comportamento + evidência + critério de aceite)

| # | Arquivo | Comportamento | Evidência | Critério de aceite |
|---|---------|---------------|-----------|-------------------|
| — | — | — | **Vazio.** | Nenhum gap inequívoco de código, teste ou doc local. |

---

## Matriz — cada `[ ]` em `specs/*/tasks.md`

Varredura: 13 `tasks.md`. Specs **sem** `[ ]`: `001a1`, `001b`, `003`, `0042`, `0043`, `0044`, `0045`, `0046`.

| Task | Spec | Classe | Por quê |
|------|------|--------|---------|
| T634 `copilot.feedback` | 004 | **OUT_OF_SCOPE** | Phase 8 pós-marco, marcada **backlog**. Não é defeito do tip. |
| T635 ação assistida | 004 | **OUT_OF_SCOPE** | Idem. |
| T636 indexação docs externas | 004 | **OUT_OF_SCOPE** | Idem. |
| T193 desenho ADR-0014 sem implementar | 001a2 | **OUT_OF_SCOPE** | `[P]` condicionado a runner self-hosted (nftables). `docs/adr/0014-…` não existe. Não é teste faltando sobre código já entregue. |
| T457–T470 reservados | 002 | **OUT_OF_SCOPE** | Numeração reservada, não tarefa. |
| T742 executar drill / medir RTO | 0041 | **SUPERSEDED** | Execução está em T780 `[x]` + `restore-drill-20260906.md` (`pass`). Checkbox antigo não reabre o drill. |
| T743 assinar evidência do ciclo | 0041 | **EXTERNAL_DEFERRED** | Assinatura humana. Mesmo fato que T781. Não inventar assinatura. |
| T750 runbook recreate | 0041 | **OUT_OF_SCOPE** | Fase 5 W5 — «NÃO neste marco». |
| T751 executar recreate com confirmação | 0041 | **OUT_OF_SCOPE** | Idem. Confirmação humana; fora do marco. |
| T752 assert `pg_roles` | 0041 | **OUT_OF_SCOPE** | Idem. |
| T753 reter T0 | 0041 | **OUT_OF_SCOPE** | Idem. |
| T760 patch nftables data0 | 0041 | **OUT_OF_SCOPE** | Fase 6 W6 — «NÃO neste marco». Firewall de host. |
| T761 regressão isolation | 0041 | **OUT_OF_SCOPE** | Idem. |
| T762 apply com confirmação | 0041 | **OUT_OF_SCOPE** | Idem. |
| T763 verificar SSH negado | 0041 | **OUT_OF_SCOPE** | Idem. |
| T781 assinar stub do drill | 0041 | **EXTERNAL_DEFERRED** | Operador de Plataforma. Stub diz **PENDENTE**. |
| T784 enrichment OpenBao no drill | 0041 | **OUT_OF_SCOPE** | Standalone declara hash N/A / PG-only de propósito. Não é ramo já implementado sem teste. Cofre fora desta passagem. |
| T1407 (Phase 4) F2 3+1 | 0047 | **EXTERNAL_DEFERRED** | Sessão não iniciada. Pré-voo 2026-09-25. **Não fechar.** |
| T1407 (Phase 6) F2 3+1 | 0047 | **EXTERNAL_DEFERRED** | Mesma execução. Veredito corrente continua `PENDING_RO_CREDENTIAL_RESEED`. |

Nenhum `[ ]` é **DONE** por trabalho novo neste tip: o que já estava no disco segue coberto pela fase 0 (T783 inclusive). Nenhum `[ ]` virou **NOW**.

---

## EXTERNAL_DEFERRED (congelados — não são NOW)

| Item | Estado no tip `1b720ff` | Evidência | Por que não é NOW |
|------|-------------------------|-----------|-------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | Veredito da auditoria e do recheck | `f2-fortigate-sc-ftg-w-desbloqueio-audit-20260928.md` | Reseed pela UI/cofre. OpenBao parado; API de cofre não chamada. |
| `PRECHECK_HOST_IDENTITY_DRIFT` | Certificado observado em `:443` não coincide com o pin armazenado. Sem re-pin | mesmo stub | Achado concorrente. Re-pin é proibido nesta campanha. |
| `PENDING_SOD_EXECUTOR` | Formulário §6 sem 3º executor | mesmo stub · formulário humano | Humano / admin plataforma. Formulário não se edita aqui. |
| Janela 2026-09-25 | `12:00Z`–`14:00Z` está no passado em 2026-09-28 | mesmo stub | Não se revalida por documento. Sem criar janela. |
| AWX `.81` parado | `compose-awx-lab-api-1` **Exited** | mesmo stub | Sem start e sem job. |
| **T1407** | `[ ]` duas vezes. Sessão **não** iniciada | `specs/0047-lab-fortios-leitura/tasks.md` | Live 3+1. **Não fechar.** |
| **B-037-E3** | `PENDING_OFFLINE` | `docs/backlog.md` | Prova no equipamento RouterOS. **Não alterar.** |
| `PENDING_OPERATOR_TTY` | Reset admin interativo | `f1-admin-password-rotation-20260921.md` | TTY humano. |
| Itens PM | **B-025** (commit só quando autorizado) · **B-030** · **B-043** / **B-043b** · **T781** / **T743** · **B-017** / W5 · **B-033** · B-038-CML-WRITE | `docs/backlog.md` · tasks 0041 | Decisão humana. |
| **B-045c** residual | **DEFERRED_SCOPE** | `b045c-write-cleanup-20260925.md` | Fora do extrato mínimo. |

`GO_REAL_SESSION` Forti permanece **NO_GO**. O recheck 2026-09-28T02:50Z (commit `1b720ff`) repete o veredito `PENDING_RO_CREDENTIAL_RESEED`.

---

## Cruzamento (só gaps inequívocos)

Três perguntas, no tip `1b720ff`. Resposta das três: **não há NOW**.

### 1. Requisito já implementado cujo teste pedido na própria task não existe

- **T783 / SC-074.** Contrato nomeia `POST /api/auth/login` e `GET /api/session/scope`. Teste `apps/web/tests/unit/erro-interno-p0.spec.ts` cobre URL ausente e porta recusada nos dois, corpo só `{ error: erro_interno }`. Task `[x]` em `1c3e5e8`. **Não reabrir.**
- **T311.** A task cita `apps/web/tests/integration/connector-states.spec.ts`. Esse caminho não existe. O comportamento pedido (sete estados contra serviço, sem injeção no classificador) está em `apps/worker/tests/test_connector_estados_reais.py`, cabeçalho «T311». Não é teste ausente. **Não** editar `tasks.md` para corrigir o caminho.
- **Códigos fail-closed nomeados** em `f2-fortios-live-prerequisites.ts` (`PRECHECK_HOST_IDENTITY_DRIFT`, `PRECHECK_RO_VAULT_UNAVAILABLE`, `PENDING_RO_CREDENTIAL_RESEED`, `PENDING_WRITE_CREDENTIAL`, `PENDING_SOD_EXECUTOR`, `PENDING_WINDOW_REAPPROVAL`, `PRECHECK_SESSION_EXPIRED`, `PENDING_HW_HOMOLOGATION`, `PRECHECK_PLAYBOOK_HASH_DIVERGE`, `PRECHECK_CONNECTIVITY_FAIL`, `PRECHECK_OBJECT_CONFLICT`, `f2_fortios_transicao_invalida`) têm assert nos specs `f2-fortios-live-prerequisites`, `f2-fortios-security-negatives`, `f2-fortios-session-guards`, `f2-fortios-create-preflight`, `f2-fortios-prep`. Sem ramo nomeado pela task ou pelo contrato de 0047 sem teste correspondente.

### 2. Doc operacional corrente que contradiz o tip

- Brief 0047 §4 (correção 2026-09-28) já tirou T1422 da lista de bloqueio live. Alinha com tasks `[x]`.
- O parágrafo de estado do formulário humano (`docs/runbooks/sc-ftg-w-address-object-human-decision.md`) ainda diz TLS **REPIN_OK** e janela **não** expirada, citando o pré-voo 2026-09-25T07:56Z. O tip `1b720ff` registra drift de identidade e janela no passado. **Não é NOW:** a tarefa proíbe editar o formulário; a frase é o registro daquele pré-voo; drift e janela são EXTERNAL. Snapshots de 2026-09-25 que dizem REPIN_OK (`f2-fortigate-tls-repin-20260925.md`, reconciliação e pré-voo daquele dia) não se reescrevem.
- A linha T1407 Phase 4 ainda diz «TLS OK; HW/AWX OK» ao citar o mesmo pré-voo. **Não** se edita `tasks.md`. AWX parado e drift vivem na auditoria de 2026-09-28, não como tarefa local.
- Backlog B-038-FTG-AWX «feito» descreve o rebuild da imagem (T1421 `[x]`), não afirma que o container `.81` está de pé agora. O Exited é EXTERNAL.

### 3. Código fail-closed com ramo sem teste, quando a task ou o contrato nomeia o ramo

- FR-075 / SR-041-04 nomeiam só login e GET scope. Os dois ramos estão no teste T783.
- O `catch` genérico de `withRequestContext` / `withRequestIdentity` (`erro_interno`, SR-014) não é o P0 nomeado por T783. Não se abre teste novo em volta dele.
- Observações já classificadas na fase 0 (F-L4 `name_conflict`, F-M4 cleanup audit) continuam comportamento intencional e testado. Sem telemetria nova.

---

## O que foi descartado como NOW

| Candidato | Por que não entrou |
|-----------|-------------------|
| T1407 e as duas linhas `[ ]` | EXTERNAL live. Texto «TLS OK» é citação do pré-voo de 25/09. |
| `PRECHECK_HOST_IDENTITY_DRIFT` | EXTERNAL. Sem re-pin. Código do ramo já tem teste unitário. |
| Formulário: REPIN_OK e janela não expirada | Proibido editar o formulário. Snapshot do pré-voo, não fila de código. |
| AWX `.81` Exited | EXTERNAL. Sem subir AWX. |
| T742 | SUPERSEDED por T780 + evidência `pass`. |
| T743 / T781 | Assinatura humana. |
| T750–T763 | Fora do marco 0041. |
| T784 | Não implementado de propósito no standalone; mexe em cofre. |
| T193 / ADR-0014 | Planejamento de runner. Sem implementar o workflow. |
| T634–T636 | Backlog pós-marco. |
| T457–T470 | Reserva de numeração. |
| T311 caminho `.spec.ts` | Teste dos sete estados existe no pytest do worker. Sem regressão. |
| T783 | Coberto. Não reabrir. |
| B-025, B-030, B-043, B-017, CML WRITE, B-045c, B-037-E3, TTY, B-026, B-028 | PM, TTY, escopo adiado ou prova em equipamento. |
| Atualizar brief/backlog só para repetir o drift | Veredito corrente já é `PENDING_RO_CREDENTIAL_RESEED`. Drift está na evidência de 2026-09-28. Não é comportamento incorreto no código. |

---

## Confirmações

- [x] Sem Phase Spec Kit em `tasks.md`
- [x] `tasks.md` e formulário humano SC-FTG-W não editados
- [x] T1407 permanece `[ ]` · B-037-E3 não editado
- [x] EXTERNAL não marcado DONE
- [x] Sem push / merge
- [x] Sem segredo, FP TLS completo, IP de bancada, `.env`, PEM, JWT
- [x] Sem I/O `.86` / CML / RouterOS / RB5009 / Proxmox / produção
- [x] **CAMPANHA_CONTINUA** · NOW **vazio**
