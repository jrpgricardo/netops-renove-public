# Backlog priorizado — pós prep W4-C (0045)

**Data**: 2026-09-18 · **VM de referência**: `lab-a` (`10.0.2.82`)  
**Escopo deste documento**: ordenar itens **abertos** após prep W4-C commitada; **não** autoriza I/O WRITE, apply firewall, revoke nem encerramento de piloto.

**Evidência de contexto**

| Marco | Estado | Fonte |
|-------|--------|--------|
| W4-C prep (GETs transients, runbooks, UX gate fechado) | Concluída (sem WRITE real) | `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`, **B-031** |
| SC-134-R (leitura) | Pass + cleanup sessão 2026-09-18 | `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` |
| **SC-134 (escrita 3+1)** | **Não pronta** — D-C-01 **B**, D-C-02 **B**, D-C-07 **B** (2026-09-18); gate server-side HW **A** diferido (**T1265**) | `checklist-sessao-sc-134.md`, **T1261** |
| Phase 6 (0045) | T1257–T1258, T1260–T1262, **T1265** abertos | `specs/0045-piloto-lab-routeros-vlan/tasks.md` |

---

## Classes de prioridade

| Classe | Significado |
|--------|-------------|
| **bloqueador de produção** | Impede promoção/piloto persistente ou expõe falha fechada de segurança/compliance na trilha — independente do piloto RouterOS lab |
| **pré-requisito SC-134** | Deve preceder ou acompanhar a **sessão WRITE** governada; prep de código/docs permitida; **não** equivale a “SC-134 liberada” |
| **próximo release** | Incremento produto/0044/0041/convergência fora do gate HW RouterOS |
| **pós-MVP** | Após piloto 0045 ou escopo explícito futuro (CML/Forti, funcionalidades administrativas) |

---

## Tabela resumo (ordenada dentro da classe)

| ID | Classe | Prioridade | Resumo | Bloqueio / próximo passo |
|----|--------|------------|--------|---------------------------|
| **B-017** / W5-Inc41 | bloqueador de produção | P0 | `netops_owner` SUPERUSER no volume persistente — RLS não garantida na instalação | T781 + confirmação PM + recriação volume com backup validado |
| **T781** | bloqueador de produção | P0 | Evidência drill B-004 com `pass` sem assinatura Operador | Assinatura Operador de Plataforma (decisão PM A) |
| **T639** | bloqueador de produção | P0 | Copiloto produção sem DPA LLM | Decisão PM / legal (G) |
| **B-013** | bloqueador de produção | P0 | Classificação **mantida** no roadmap 2026-09-06/11 — corpo do item marca RESOLVIDO (0016); **não fechar** aqui sem evidência de promoção | Confirmar estado em instalação alvo vs. harness |
| **D-C-01** (auth escrita) | pré-requisito SC-134 | P1 | **B** (2026-09-18) — sem sessão agora | Só **A** desbloqueia T1258/T1261/T1265 |
| **D-C-02** (allowlist) | pré-requisito SC-134 | P1 | **B** — somente proposta | Sem apply até nova decisão PM |
| **D-C-07** (operadores/janela/backup) | pré-requisito SC-134 | P1 | **B** — ADR-0039 (mesmo usuário OK se RBAC) | Nomear janela+backup+operador(es) |
| **T1261** / T1241–T1243 | pré-requisito SC-134 | — | Sessão SC-134 **3+1** — `missing` | Checklist + VMs `.82`/`.81`; **sem** exigir três pessoas distintas |
| **T1265** | pré-requisito SC-134 | P1 | Gate server-side HW `409 sessao_escrita_nao_autorizada` — **aprovado A**; não implementar agora | Após D-C-01 **A** + modelo de sessão |
| **T1257** | pré-requisito SC-134 | P1 | Ligar `livePrecheck` no execute (default OFF) — `partial` | Só com sessão WRITE |
| **T1258** | pré-requisito SC-134 | P1 | Alias WRITE OpenBao + vínculo UI — `missing` | **Depois** de D-C-01 **A** |
| **T1262** | pré-requisito SC-134 | P2 | Códigos UI-only vs OpenAPI v3 — `unrequested` | Alinhar contrato antes de execute emitir códigos novos |
| **T1260** | pré-requisito SC-134 | P3 | Parser `serial_number` / `uptime` (AC-B03 parcial em SC-134-R) — `partial` | Melhoria leitura; SC-134-R já pass com nota parcial |
| **B-033** | pré-requisito SC-134 | P2 | Hardening lab `.82`: bootstrap file, OpenBao `-dev` logs, bind web (1/3 mitigado) | Rotação bootstrap só com auth PM; restringir logs |
| **B-031** (trilha WRITE) | pré-requisito SC-134 | P1 | Piloto 0045 — prep W4-C ✅; WRITE live **bloqueado** | Orquestra T1257→T1258→T1261 |
| **B-030** | próximo release | P1 | TX longa em `POST …/executar` durante launch AWX | Aprovação PM para implementar proposta `withRequestIdentity` |
| **B-026** | próximo release | P2 | Paridade DomainError × enum OpenAPI | PM confirmou 2026-09-11 |
| **B-028** | próximo release | P2 | E2E reprovar/cancelar + UX conflito (T948) | Pacote UX |
| **0044 W1–W2-AwxReal** | próximo release | P1 | AWX real laboratório (simuladores) | Implementação autorizada T1018; firewall D-6-08 nomeado |
| **B-003**, **B-006** | próximo release | P2 | Escopo sistema trilha; `org.update` sem rota completa | Decisões PM E/F |
| **0041 T783–T785** | próximo release | P2 | Convergência Inc 4.1 | Conforme spec |
| **B-025** | próximo release | P3 | Paridade `rejectPlan` × expirado — pronto commit quando autorizado | Sem commit até PM |
| **B-037** | pós-MVP | P1 | Encerramento piloto RouterOS (doc-only; **NÃO EXECUTAR**) | Após SC-134 verde **ou** aborto PM documentado |
| **B-038** | pós-MVP | P2 | Pilotos CML (`.85`) / FortiGate-VM (`.86`) | Escopo PM + **B-037** ou pausa formal 0045 |
| **B-029** | pós-MVP | P2 | Hardware produção / bancada além lab 0045 | Fora lab_class; confirmação nomeada |
| **B-001**, **B-019**, **B-020–B-022** | pós-MVP | P3 | Admin, INPUT `netops-data0`, CI firewall, Copiloto pós-piloto | W6-Inc41 ≠ dia W5 |

---

## Detalhe — itens solicitados explicitamente

### B-037 · Encerramento piloto (0045)

- **Classe**: pós-MVP (depende de fim ou aborto da trilha WRITE).
- Plano: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md`.
- **Não executar** na fase atual; revoke RO/WRITE e trap allowlist **depois** da sessão SC-134 ou decisão PM de abortar (retenção RO **D-B-09 A** até lá).

### B-038 · CML / FortiGate-VM

- **Classe**: pós-MVP.
- Plano: `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md`.
- VMs `.85`/`.86` só com escopo explícito; **proibido** copiar `.env` entre VMs.

### B-030 · Transação durante launch AWX

- **Classe**: próximo release (0044 / Corte B).
- Risco documentado; proposta em `docs/reports/2026-09-14-b030-proposta.md`.
- Não bloqueia gate E2E SC-119; tratar antes de carga/concorrência em produção AWX.

### B-033 · Hardening lab `.82`

- **Classe**: pré-requisito SC-134 (operacional lab — reduz risco de vazamento durante sessões).
- Bind web mitigado (`127.0.0.1:3000`); bootstrap e logs OpenBao `-dev` **pendentes** sem auth PM para rotação.

### Phase 6 — T1257, T1258, T1260–T1262

| Task | Tipo | Classe | Nota |
|------|------|--------|------|
| **T1257** | [I] | pré-requisito SC-134 | Código: precheck live no execute; gate env + sessão |
| **T1258** | [I] | pré-requisito SC-134 | Operacional: WRITE alias — **após** auth escrita |
| **T1260** | [I] | pré-requisito SC-134 | Discovery parser — qualidade SC-134-R, não gate WRITE |
| **T1261** | [V] | pré-requisito SC-134 | **Sessão SC-134** — permanece **bloqueada** |
| **T1262** | [D] | pré-requisito SC-134 | Contrato / códigos UX |

T1259, T1263, T1264 **fechados** 2026-09-18 (fora desta lista de abertos).

---

## Bloqueadores de produção (lista herdada — inalterada)

Conforme `docs/backlog.md` § 2026-09-06 / 2026-09-11:

1. **B-017** / W5-Inc41 — volume PostgreSQL bootstrap superuser  
2. **T781** — assinatura evidência W4 / drill  
3. **T639** — DPA LLM copiloto  
4. **B-013** — trilha org sem env (verificar alinhamento corpo RESOLVIDO vs. classificação)

Nenhum item acima foi fechado neste relatório **sem evidência nova**.

---

## Sequência operacional recomendada (RouterOS lab)

1. Decisões PM (2026-09-18): **D-C-01 B**, **D-C-02 B**, **D-C-07 B** — SC-134 permanece bloqueada.  
2. Quando PM elevar **D-C-01 → A** + nomear papéis/janela (**D-C-07 → A**) + (opcional) **D-C-02 → A**:  
   - implementar **T1265** (gate server-side HW `409 sessao_escrita_nao_autorizada`);  
   - **T1257** (+ **T1262** se contrato for tocado);  
   - **T1258** (credencial WRITE offline + UI);  
   - **T1261** / T1241–T1243 — sessão SC-134 (**não antecipar**).  
3. **B-037** encerramento (PM).  
4. **B-038** ou incremento seguinte.

Roadmap correlato: `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md`.

---

## Referências

- Backlog: `docs/backlog.md` (§ Classificação 2026-09-18 pós W4-C)  
- Tasks 0045: `specs/0045-piloto-lab-routeros-vlan/tasks.md` (Phase 6)  
- W4-C prep: `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`
