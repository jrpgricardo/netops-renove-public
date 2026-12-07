# Checklist — release readiness **local** (2026-09-25)

**Escopo:** prontidão de fechamento **local** no laboratório NetOps.  
**Fora de escopo:** release remoto, tag de produção, push, PR remoto, promoção a cliente.

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| tip_referência_início | `1184a6c` |
| tip_corrente | `f3da8bb` (`lab-a` / `.82`) · Agente E |
| tip_E_prévio | `3310917` |
| tip_E2_histórico | `70b6b6e` |
| tip_Docs-E1b | `d59e400` (histórico) |
| branch_docs | `docs/release-readiness-reconciliation` (histórico) |
| evidência_campanha | `docs/ops/evidence/campanha-desenvolvimento-final-20260925.md` |
| evidência_Docs-E1b | `docs/ops/evidence/docs-e1b-sdd-matrix-20260925.md` |
| evidência_E2 | `docs/ops/evidence/e2-release-readiness-20260925.md` |
| evidência_Agente_E | `docs/ops/evidence/campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md` |
| matriz_SDD | `docs/reports/2026-09-25-sdd-reconciliation-campanha.md` |
| fila | `docs/ops/evidence/campanha-fila-continua-20260925.md` |

## 1. Estado de produto (fatos)

- [x] F1 RouterOS lab concluída; residual **B-037-E3** = `PENDING_OFFLINE`
- [x] F1 CML controller concluída
- [x] F1 Forti concluída (discovery parcial documentada)
- [x] F1 IOS-XE IOL (`iosxe-ro`) RO concluída; F2 = **`F2_UNSUPPORTED_ON_IOL`**
- [x] F2 CML VLAN L2 concluída **somente** em `iosxe-l2-cand-lab`
- [x] Forti F2 Address Object: código/sim/catálogo = **`DEV_READY_PENDING_LIVE_PREREQUISITES`** · **T1422 DONE**
- [x] Forti F2 live **não** GO: RO reseed · SoD executor · janela (WINDOW_OPEN ≠ GO) · **T1407**
- [x] Docs T1329 / PRODUCT-BRIEF 0047 · B-044 + B-044-F2 · B-045* · H-F2-* · C3 · D2 · D3 · Docs-E1b · E2 · E1c · Agente E · B/C/D — **DONE** no tip
- [x] **NOW** produto Autonomia = **vazio** (tip `f3da8bb`)

## 2. Qualidade local (Integrador) — inventário de gates

| Gate | VM | Último PASS conhecido | Nota |
|------|-----|----------------------|------|
| typecheck / lint / unit / contract / trace | `.82` | campanha / fatias B/C/D | tip corrente |
| gitleaks | `.82` | campanha | sem segredo neste pacote docs |
| worker gates | `.82` | campanha | |
| `coverage:gate` | `.80` | **PASS** 81.12% | pré-B/C/D — hipótese reexecutar se runtime material |
| E2E/axe full | `.81` | **PASS** 31/11 | pré-D — hipótese reexecutar se UI material |
| `/speckit.converge` | — | Agente E | 0045/0046 **converged**; **0047** live **EXTERNAL** (T1407); **sem** Phase Spec Kit artificial |

## 3. Documentação / rastreio

- [x] Stub campanha criado (`campanha-desenvolvimento-final-20260925.md`)
- [x] Pendências externas com critério de desbloqueio em `docs/backlog.md`
- [x] SDD/specs reconciliados; specs **0045/0046 converged**; **0047** live EXTERNAL (só T1407)
- [x] Parecer segurança (Agente H/F) — NO_GO live; código sem bypass
- [x] H-F2-I1: stub alias WRITE sem IP literal completo (`lab-a` / `.82`)
- [x] **E2:** checklist + evidência + fila
- [x] **Agente E tip `f3da8bb`:** T1422 DONE reconciliado na matriz §7

## 4. Segurança / lab (inegociável)

- [x] Sem push neste checklist
- [x] Sem segredo versionado neste pacote docs
- [x] Sem declarar release remoto ou sessão live PASS inexistente
- [x] Sem mutação live não autorizada neste lote docs
- [ ] Tags / allowlists / sessões WRITE temporárias = 0 no fechamento operacional (ops — fora deste docs-only)

## 5. O que **não** é “release ready” ainda

| Item | Motivo |
|------|--------|
| SC-FTG-W live | Bloqueios humanos/cofre/janela · **T1407** |
| F2 em `iosxe-ro` | Feature set IOL — unsupported |
| B-037-E3 | Remoção WRITE no equipamento — offline |
| `GO_REAL_SESSION` Forti | EXTERNAL Forti acima |
| Push / origin | Proibido nesta campanha |
| coverage `.80` + E2E `.81` | PASS na campanha — não desbloqueiam live |
| NOW produto | **vazio** — só EXTERNAL/BLOCKED para GO live |

## EXTERNAL explícitos (critério de desbloqueio)

| Código / item | Owner |
|---------------|-------|
| `PENDING_RO_CREDENTIAL_RESEED` | Operador lab / UI OpenBao `.82` |
| `PENDING_SOD_EXECUTOR` | Admin plataforma |
| Janela SC-FTG-W (WINDOW_OPEN ≠ GO) | Solicitante/aprovador |
| **T1407** SC-FTG-W 3+1 live | Operação pós pré-reqs |
| **B-037-E3** `PENDING_OFFLINE` | Operador bancada RouterOS |
| `PENDING_OPERATOR_TTY` | Operador |
| CML WRITE unbound RETAIN | PM |
| `GO_REAL_SESSION` Forti | Operação |

> **SUPERSEDED EXTERNAL:** T1422 republicar `content_hash` PG → **DONE**.

## Veredito local (E2 / Agente E)

| Veredito | Estado |
|----------|--------|
| `LOCAL_DEV_READY_EXTERNAL_PENDENCIES` | **Aplicável** — tip `f3da8bb`; NOW vazio; só EXTERNAL/BLOCKED para live |
| `CAMPANHA_CONTINUA` | **Sim** — EXTERNAL ≠ encerramento |
| `CHECKPOINT_AGUARDANDO_EXTERNO` | **Sim** — SC-FTG-W **NO_GO_REAL_SESSION** |
| `LOCAL_BLOCKED` | Não (docs-only Agente E) |

*Não usar* `RELEASE_REMOTE_READY` / `PRODUCTION_READY` neste artefato. **Sem push.** **Sem Phase Spec Kit artificial.** **T1407 / B-037-E3 permanecem abertos.**

## Nota — pacote local (2026-10-15)

Sem release remota, sem push e sem prontidão de produção. O browser cobriu `bdf4473`. O HEAD `86edf9f` só registra esse resultado e o script `tests/e2e/run-t948.sh`; não foi executado no browser.

| Item | Implementado | Validado localmente | Validado no browser | Depende de operação live |
|------|--------------|---------------------|---------------------|--------------------------|
| Teto absoluto de sessão (`627dbc0`) | Trocar o escopo não reabre a sessão depois do teto a partir de `created_at` (padrão 12 h). A inatividade deslizante não o estende. | Teste de integração já existente; esta campanha não o repetiu. | Não. | Não. |
| B-030 | HTTP de launch, rollback e callback fica fora da transação. `launch_incerto` não é relançado. | Direcionado (`b05151a`, `2131c8b`, `8148afd`). | Não. | Certificação com AWX real. |
| B-048 | Só intenção `pendente` é retomada. `GET` do job só associa com `awx_job_id` gravado e `execution_id` da compensação. Sem esse vínculo não há resolução automática. Não é exatamente uma vez. | Direcionado. Smoke da tela de intenção não executado. | Não. | Consulta e desfecho em AWX real. |
| B-026 | Os códigos HTTP citados já estão no enum vigente. Sem versão nova de contrato. | Conferência do enum; teste de contrato não reexecutado. | Não. | Não. |
| B-043 / B-043b | Banner SC-134 distingue leitura de escrita. `sod_policy` aparece como texto do valor recebido, sem seletor. | Testes de fonte/render. | Não. | Não. |
| B-028 | Conflito bloqueia a submissão. Recusa não aparece como sucesso. Um segundo envio durante a requisição é ignorado. | Unitários da fatia. | T948 3/3 em 20,6 s e smoke na mesma execução, `.81`, commit `bdf4473`. | Não para esta jornada. |

### Imagem e smoke da intenção — 2026-10-15

Commit testado: `85354bc`. Checkout isolado na `.81`, sem alterar o clone antigo. Não é prontidão de produção e não certifica B-030 nem B-048 ao vivo.

- Build: passou. Tag local `netops-web:entrega-85354bc`, image ID `sha256:8b80226a029f220e73ea0ebfdd70704d0e0b34d1a447d027b7b6a2b672ffa511`. Sem deploy e sem migration em banco persistente.
- Arquivos exigidos pelo `web.Dockerfile`, inclusive `0063_automation_rollback_intent.sql` e `0064_rollback_intent_leitura.sql`, estão na imagem e batem com o checkout. Isso não executa as migrations.
- Smoke da tela de intenção: bloqueado, não executado. O painel só entra na tela depois da resposta de `POST executar` ou `POST rollback`. Abrir um plano, mesmo com intenção já gravada, não a mostra. Esses POST ficam fora desta rodada. A aplicação não foi alterada para o teste.

### Consulta da intenção ao reabrir o plano — 2026-10-15

A tela passa a localizar a execução de ida do plano por `GET /api/automacao/execucoes` e a ler a intenção em `GET /api/automacao/execucoes/{id}`. Compensação não substitui a ida. Várias idas: permanece a mais recente, com o id visível. Não há POST de executar, rollback ou reconciliação ao abrir a tela.

- Testes unitários da consulta: passaram (reabrir, ausência, falha de leitura, resposta de outro plano). Typecheck e lint da fatia passaram.
- Smoke no harness efêmero da `.81`, checkout `bdf4473` com a tela corrigida, banco descartável, sem chamada externa: 1/1 em 2,6 s. Abrir o plano mostrou `resultado_incerto` e o texto de envio não confirmado; o reload repetiu a consulta; o painel não tinha botão; não houve POST `/executar` nem `/rollback`.
- A imagem `netops-web:entrega-85354bc` e a branch `release/netops-entrega-local-20260928` (`85354bc`) não incluem esta correção.

### Filtro da execução por plano — 2026-10-15

`GET /api/automacao/execucoes` aceita `plan_id` opcional, aplicado no banco antes da ordenação e do limite de 50. Sem o parâmetro, a lista global permanece. `papel=ida`, só junto do plano, pede a execução de origem; compensação não ocupa o lugar e status terminal continua visível. Identificador ou papel inválido responde `requisicao_malformada`. A tela usa essa consulta. O item da resposta não mudou.

- Consulta de integração: a ida do plano apareceu fora das 50 globais; 50 compensações mais novas não a substituíram; outro tenant recebeu lista vazia. Sem filtro, a página global continuou com 50 itens.
- Testes unitários do parâmetro e do descarte de resposta atrasada, contrato da rota e typecheck/lint da fatia passaram. O smoke de reabertura já aprovado não foi repetido.
