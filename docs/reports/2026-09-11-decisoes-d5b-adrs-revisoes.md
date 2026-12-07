# Relatório de decisões — D-5-B + ADRs + revisões (2026-09-11)

**Destinatário:** Ricardo (PM)  
**Modo:** somente leitura / decisão — **sem commit, sem implementação Corte B, sem alteração de código/VM/Git/infra.**  
**Fontes:** `specs/0043-automacao-governada-corte-b/`, ADRs 0029–0032, revisões subagentes B-025…B-028, coerência 0042/0043, prontidão W5/T781/B-017.

Use as caixas **`[ ] Aprovar` / `[ ] Rejeitar` / `[ ] Pedir revisão`** (ou a letra da opção) para responder.

---

## A. Decisões D-5-B-01 … D-5-B-10

### D-5-B-01 — Quem dispara `executar` após plano `aprovado`?

| Opção | Descrição |
|-------|-----------|
| **A** | Só `gestor` / `admin_plataforma` |
| **B** | Também o `engenheiro` autor do plano |
| **C** | Papel executor dedicado (novo ou mapeado) |

**Recomendação:** **A** no piloto; **C** se a operação tiver função NOC/change distinta.  
**Segurança:** A/C maximizam segregação; B aproxima quem propôs da escrita (pressão operacional).  
**Operação:** A exige gestor na mesa no go-live; B reduz fila; C exige cadastro de papel.  
**Decisão necessária:** escolher A, B ou C (define células `automation.execution.execute` na matriz).

`[ ] A`  `[ ] B`  `[ ] C`  `[ ] Pedir revisão`

---

### D-5-B-02 — Segregação de funções na execução

| Opção | Descrição |
|-------|-----------|
| **A** | Bastam os 2 papéis do Corte A (solicitante ≠ aprovador); executor pode ser o aprovador |
| **B** | Executor ≠ solicitante |
| **C** | Executor ≠ solicitante ≠ aprovador (três papéis) |

**Recomendação:** **B** no piloto (executor ≠ solicitante); **C** se compliance exigir três olhos.  
**Segurança:** C > B > A; A permite aprovador disparar escrita sozinho após o próprio approve.  
**Operação:** C precisa de três pessoas disponíveis na janela; B é o meio-termo usual de change.  
**Decisão necessária:** A/B/C; aplica-se também a rollback (ADR-0031) salvo exceção explícita.

`[ ] A`  `[ ] B`  `[ ] C`  `[ ] Pedir revisão`

---

### D-5-B-03 — Fora da janela de mudança

| Opção | Descrição |
|-------|-----------|
| **A** | Bloquear com `409 fora_da_janela` |
| **B** | Warning + confirmação extra |
| **C** | Só risco alto bloqueia; risco médio/baixo segue com warning |

**Recomendação:** **A** para escrita; documentar depois exceção de incidente (rollback) se necessário.  
**Segurança:** A evita change fora de CAB; B/C aumentam risco de bypass humano sob pressão.  
**Operação:** A pode atrasar emergência; B/C flexíveis mas auditáveis.  
**Decisão necessária:** A/B/C + se rollback de incidente fura janela (implicação ADR-0031).

`[ ] A`  `[ ] B`  `[ ] C`  `[ ] Pedir revisão`

---

### D-5-B-04 — Rollback após falha de pós-checagem

| Opção | Descrição |
|-------|-----------|
| **A** | Automático se `rollback_declared` |
| **B** | Somente humano (nova execução de compensação) |
| **C** | Conforme campo do playbook (catálogo escolhe A ou B) |

**Recomendação:** **C** (alinha Constitution V / declaração por risco); risco alto sem declaração **não publica**.  
**Segurança:** A reduz janela de dano mas escreve sem humano no instante; B maximiza humano; C tipifica.  
**Operação:** C exige disciplina de catálogo (D-5-B-05); A precisa timeout/retenção (D-5-B-08).  
**Decisão necessária:** A/B/C.

`[ ] A`  `[ ] B`  `[ ] C`  `[ ] Pedir revisão`

---

### D-5-B-05 — Quem publica o catálogo de playbooks

| Opção | Descrição |
|-------|-----------|
| **A** | Só `admin_plataforma` |
| **B** | `admin_plataforma` + `gestor` |

**Recomendação:** **A** no piloto (superfície mínima); **B** se o gestor for dono do CAB local.  
**Segurança:** A reduz quem introduz templates de escrita; B amplia blast radius de publicação errada.  
**Operação:** A centraliza; B agiliza filiais.  
**Decisão necessária:** A ou B (célula `automation.catalog.publish`).

`[ ] A`  `[ ] B`  `[ ] Pedir revisão`

---

### D-5-B-06 — Fornecedores e classes de escrita no Corte B

**Opção sugerida (lista fechada a nomear):**  
ex. vendors `cisco_ios`, `juniper_junos` (+ outros que o PM listar); classes `acl`, `interface`, `routing`, …  

**Recomendação:** lista **mínima** de 1–2 vendors + 2–3 classes no piloto; deny-by-default (ADR-0032).  
**Segurança:** lista vazia = zero escrita; lista ampla demais dilui política.  
**Operação:** cada linha exige playbook + limite + teste.  
**Decisão necessária:** enumerar vendors e `command_class` permitidos no Corte B (texto livre abaixo).

Vendors: _______________________________  
Classes: _______________________________  
`[ ] Aprovar lista`  `[ ] Pedir revisão`

---

### D-5-B-07 — Pré-validação extra em risco alto

| Opção | Descrição |
|-------|-----------|
| **A** | Só playbook catalogado + allowlist + backup recente |
| **B** | Exigir check adicional **nomeado** (não Batfish neste corte) |

**Recomendação:** **A** no Corte B; nomear check extra só se o PM já tiver ferramenta operacional.  
**Segurança:** B aumenta garantia; A já fecha allowlist/backup/catálogo.  
**Operação:** B introduz dependência nova (parada de infra se for serviço).  
**Decisão necessária:** A ou B (+ nome do check se B).

`[ ] A`  `[ ] B (nome: _______)`  `[ ] Pedir revisão`

---

### D-5-B-08 — Timeout do job AWX e retenção de evidência

**Valores a definir** (exemplos da spec: timeout **30 min**; retenção **90 dias**).  

**Recomendação:** timeout 30 min; retenção ≥ retenção de auditoria do par (ou 90 dias se maior).  
**Segurança:** timeout curto limita job zumbi; retenção curta demais perde forense.  
**Operação:** timeout longo consome slot AWX; retenção longa consome disco.  
**Decisão necessária:** números concretos.

Timeout: _______ min Retenção evidência: _______ dias  
`[ ] Aprovar`  `[ ] Pedir revisão`

---

### D-5-B-09 — Topologia AWX e callback

| Opção | Descrição |
|-------|-----------|
| **A** | AWX dedicado da instalação; callback autenticado (mTLS + claim) na web |
| **B** | Outra topologia (descrever) |

**Recomendação:** **A** (alinha ADR-0029/0030; corpo não é fonte de tenant).  
**Segurança:** A evita confiar em `org_id` no JSON; B só se documentar identidade e rede.  
**Operação:** A = dependência Compose/host nova (parada Constitution).  
**Decisão necessária:** A ou B (+ descrição se B).

`[ ] A`  `[ ] B (descrição: _______)`  `[ ] Pedir revisão`

---

### D-5-B-10 — Credencial de equipamento no disparo

| Opção | Descrição |
|-------|-----------|
| **A** | OpenBao SoT + secret-bridge na web no launch (ADR-0016 / 0032) |
| **B** | Credencial só no cofre do AWX (segundo cofre) |

**Recomendação:** **A**. **B** exige ADR excepcional à Constitution I.  
**Segurança:** A mantém um cofre e trilha NetOps; B fragmenta rotação/auditoria.  
**Operação:** A exige bridge no launch; B familiar a quem já opera AWX.  
**Decisão necessária:** A ou B (B = autorização explícita de exceção).

`[ ] A`  `[ ] B (exceção Constitution I)`  `[ ] Pedir revisão`

---

## B. ADRs 0029–0032 (Status: Proposto)

### ADR-0029 — AWX como único engine de escrita

| Opção | Resumo |
|-------|--------|
| **A (proposta)** | AWX externo; job template = playbook catalogado; web autoriza antes |
| **B** | Escrita Nornir/NAPALM no worker |
| **C** | SSH/Rundeck/ad hoc |

**Recomendação:** **A**.  
**Impacto segurança:** catálogo + humano no circuito; sem CLI livre.  
**Impacto operação:** nova dependência AWX (Compose/VM).  
**Condicionado a:** D-5-B-09, D-5-B-10, D-5-B-05, D-5-B-06.  
**Decisão:** `[ ] Aprovar A`  `[ ] Rejeitar`  `[ ] Pedir revisão`

---

### ADR-0030 — Fronteira do worker na execução

| Opção | Resumo |
|-------|--------|
| **A (proposta)** | Web orquestra AWX/auditoria; worker **não** escreve / sem PG / sem OpenBao / sem AWX |
| **B** | Worker lança AWX ou aplica escrita |

**Recomendação:** **A** (não relaxar ADR-0010).  
**Impacto segurança:** preserva isolamento do processo Python.  
**Impacto operação:** launch concentrado na web; pré/pós de **leitura** podem reusar mTLS sem tabelas `automation_*`.  
**Condicionado a:** D-5-B-09, D-5-B-10.  
**Decisão:** `[ ] Aprovar A`  `[ ] Rejeitar`  `[ ] Pedir revisão`

---

### ADR-0031 — Rollback / compensação pós-execução

| Opção | Resumo |
|-------|--------|
| **A** | Rollback automático se declarado |
| **B** | Só humano |
| **C (proposta default)** | Conforme campo do playbook |

**Invariantes** (independentes da opção): risco alto sem `rollback_declared` não publica; compensação = playbook catalogado; fail-closed; `sucesso_parcial` imutável.  
**Recomendação:** **C** + resposta D-5-B-04.  
**Impacto segurança / operação:** ver D-5-B-04.  
**Decisão:** `[ ] Aprovar C (+ D-5-B-04)`  `[ ] Forçar A ou B`  `[ ] Pedir revisão`

---

### ADR-0032 — Allowlist de escrita + limites por fornecedor + OpenBao

| Opção | Resumo |
|-------|--------|
| **A (proposta)** | Camadas ADR-0020 + limite vendor/classe deny-by-default + OpenBao no launch |
| **B** | Só destino (sem classe/fornecedor) |
| **C** | Credenciais só no AWX |

**Recomendação:** **A**.  
**Impacto segurança:** deny-by-default auditável; evita segundo cofre.  
**Impacto operação:** tabela de limites + manutenção por vendor.  
**Condicionado a:** D-5-B-06, D-5-B-10, D-5-B-07.  
**Decisão:** `[ ] Aprovar A`  `[ ] Rejeitar`  `[ ] Pedir revisão`

---

## C. Revisões somente-leitura (contexto, não bloqueiam D-5-B)

### C.1 B-025 (`rejectPlan` × `plano_expirado`)

| Achado | Detalhe |
|--------|---------|
| Lógica | **Correta** — simétrica a `approvePlan`; OpenAPI `/reprovar` 409 `plano_expirado` atendido |
| Testes | Unitário presente; **suspeita de `it` duplicado** no spec (higiene antes do commit) |
| Gaps | Sem HTTP/contrato dedicado 409 (mesmo padrão de aprovar); E2E fica em B-028 |
| Pronto para commit? | **Quase** — remover duplicata se confirmada; depois unit + commit isolado **quando você autorizar** |

**Sua decisão (quando quiser código):** `[ ] Autorizar commit B-025`  `[ ] Pedir limpeza do teste antes`  `[ ] Adiar`

---

### C.2 Riscos B-026 … B-028

| ID | Tema | Severidade sugerida | Opções (sem implementar) | Decisão |
|----|------|---------------------|---------------------------|---------|
| **B-026** | Códigos DomainError vs enum OpenAPI | Pós-MVP (salvo compliance) | Mapear centralmente · alinhar YAML · handler `{error,code}` | `[ ] Confirmar pós-MVP` `[ ] Subir para MVP` `[ ] Pedir ADR` |
| **B-027** | `intent_text` legível por `leitor` | Próximo release / produto | Rejeitar na criação · redigir · omitir intent para leitor | `[ ] Rejeitar` `[ ] Redigir` `[ ] Omitir read` `[ ] Aceitar risco documentado` |
| **B-028** | E2E reprovar/cancelar + feedback conflito | **MVP** (pacote UX) | 2 E2E + banner “submissão bloqueada” | `[ ] Incluir no próximo pacote UX` `[ ] Adiar pós-MVP` |

---

### C.3 Coerência 0042 / 0043 / roadmap / backlog

**Alinhado:** fronteira A=governança / B=execução AWX; T914 = parada PM; Corte B não bloqueia produção do A; ADRs 0029–0032 Propostos.

**Ambiguidades a esclarecer (opcional nesta rodada):**

1. “Corte A implementado/CONVERGED” vs B-025 ainda uncommitted.  
2. Spec 0042 dizia “só API”; UI existe — checklist quality 0042 ainda com `[ ]`.  
3. Backlog: “nenhuma rota B com `?`” vs matriz já fixa leitura/janelas — **proposta:** bloquear só rotas com `?` + qualquer implementação até T914–T916.  
4. Nomenclatura **W5 Inc 4.1 (B-017)** ≠ **W5–W8 Corte B** — usar prefixo “W5-CorteB” em comunicações.  
5. “Aprovação real” no B = **execução** pós-`aprovado`, não segundo approve de plano.

`[ ] Aceitar clarificações acima como orientação`  `[ ] Pedir ajuste documental (sem commit ainda)`

---

### C.4 Prontidão W5 / T781 / B-017 (Inc 4.1 — **não** Corte B)

**Veredito: NÃO pronto para promoção.**

| Pré-requisito | Status |
|---------------|--------|
| Drill W4 `pass` (T780) | Sim |
| T0 retido documentado | Sim |
| ADR-0027 | Aceita |
| **T781 assinatura Operador** | **Pendente** |
| **Confirmação explícita PM para W5 (D7)** | **Pendente** |
| Runbook T750 materializado | Pendente |
| B-017 fechado na VM | Não (W5 é a remediação) |

**Sequência obrigatória:** T781 (Operador assina) → PM confirma W5 na hora → T750 se faltar → T751–T753 → assert `pg_roles` → smoke.  
**W6 ≠ mesmo dia civil que W5.**

`[ ] Reconheço: W5 bloqueado até T781 + minha confirmação`  
`[ ] Solicitar ao Operador assinar evidência W4 agora`  
`[ ] Não tratar W5 nesta sprint`

---

## D. Pacote mínimo para destravar implementação Corte B

Ordem sugerida após suas respostas:

1. D-5-B-01…10 preenchidos  
2. ADRs 0029–0032 → Status Aprovado (ou rejeitados com alternativa)  
3. T915 (matriz/contratos sem `?` nas rotas a implementar) + T916  
4. **Só então** autorização de implementação (código/migrações) — **fora deste relatório**

Corte B **não** depende de W5/B-017 para planejamento; **depende** de AWX/infra nova (parada própria) e de T914.

---

## E. O que este relatório NÃO autoriza

Commit · merge · push · implementação Corte B · W5/W6 · prune · reset · clean · `down -v` · firewall · volumes · credenciais · equipamento real · LLM real · AWX em lab · mudança de rede.

---

*Revisões: [B-025](14d1798b-232a-49ef-9262-8523a9e3f071) · [B-026–028](0f7d5bd7-b468-4a60-b91c-d522b1b34ca5) · [coerência](b49a1da6-e1e5-41d1-abca-d078724b7e32) · [W5](cd2809e1-6f4b-4a7b-ba96-14a783fdbb45).*
