# Product Brief — Incremento 0045 · Piloto lab RouterOS VLAN (RB5009)

**Status**: ✅ Planejamento W0 aprovado (D-7-01…12) — **sem implementação neste pacote**  
**Branch**: `feature/routeros-vlan-lab` → `specs/0045-piloto-lab-routeros-vlan/`  
**Base**: tag `v6-awx-lab-execucao-governada` / merge AWX Lab (`specs/0044`, ADRs 0029–0036)  
**Retoma**: backlog **B-029** sob ADR-0037 (bancada lab RouterOS)  
**Data**: 2026-09-15 · PM Ricardo

---

## 1. User stories (com critérios de aceite)

### US1 — Catálogo tipado `routeros` / `vlan` (P0)

Como **engenheiro**, quero um playbook homologado `vlan` em plataforma RouterOS (schema tipado, risco, pré/pós, rollback declarado), para que ninguém execute CLI solto.

**AC**

1. Publicação só por `admin_plataforma` + hash (herda D-6-07 / ADR-0034).  
2. Params fora do JSON Schema → 422; playbook de risco alto sem `rollback_declared` → 422.  
3. Par fora de `routeros`+`vlan` (piloto) → 422 `fora_do_piloto` (estende D-5-B-06 via ADR-0032 / ADR-0038).  
4. Template AWX sem linha de catálogo / hash divergente → `playbook_nao_catalogado` / `awx_drift`.

### US2 — Pré-check semântico RouterOS (P0)

Como **engenheiro**, quero pré-check (web **e** playbook) que valide bridge, tagged/untagged, VLAN ID ∈ 3000–3010, conflito e acesso admin **antes** do launch, para não escrever às cegas.

**AC**

1. Guardas Corte B permanecem: plano `aprovado`, allowlist ADR-0020, limite fornecedor, backup recente.  
2. Falha em bridge / ifaces / VLAN ID fora da faixa / conflito / sem acesso admin → bloqueia launch com código estável auditado.  
3. Alvo sem `lab_class=lab_routeros_vlan` / fora do inventário homologado → 409 `alvo_nao_laboratorio` (SC-113 herdado).

### US3 — `sod_policy` + limite deny-by-default (P0)

Como **gestor/engenheiro com permissões**, quero executar após aprovação conforme
`sod_policy` do plano (**ADR-0039** C) e limite `routeros`/`vlan` deny-by-default.

**AC**

1. `lab_rbac`: mesmo ator ok com create+approve+execute; `strict`: SoD atual.  
2. Cliente não define `sod_policy` (server-set, imutável).  
3. Ausência de linha em `automation_vendor_write_limit` → negado.  
4. Produção / sem `lab_class` → `strict` / recusa lab.

### US4 — Pós-check só-leitura + rollback catalogado (P0)

Como **gestor**, quero pós-check read-only e compensação só via playbook catalogado com disparo **humano**, para não mascarar falha nem improvisar.

**AC**

1. Pós-check não muta estado; falha → evidência + `pos_checagem_falhou`.  
2. Rollback só por playbook de compensação catalogado; resolve `rollback_playbook_id` (T1225); disparo humano (D-7-07).  
3. Parcial nunca serializado como `sucesso`.

### US5 — Credencial OpenBao + identidade de host (P0)

Como **admin_plataforma**, quero credencial **HTTPS Basic Auth** (`https_basic`: usuário e senha RouterOS) só no OpenBao (secret-bridge no launch) e identidade de host alinhada ao inventário lab.

**AC**

1. Valor de segredo só em `credential_injection` em memória; trilha/`extra_vars` passam `semSegredo()`.  
2. Host do inventário bate com identidade cadastrada (ADR-0020 + inventário lógico lab).  
3. Auditoria fail-closed.

### US6 — Plano de teste: simulador opcional + hardware RB5009 (P0)

Como **operador de validação**, quero evidência principal na **RB5009 de bancada isolado** (meta **3 idas + 1 rollback**), com simulador RouterOS VLAN **opcional**.

**AC**

1. SC-134 (HW) é o critério principal; SC-133 (sim) opcional (D-7-03 **B**).  
2. nftables / allowlist de host **não** neste pacote — D-7-11 exige autorização nomeada posterior.  
3. Evidência sanitizada; zero IP/senha no git.  
4. WIP LLM/demo permanece em branch separada (D-7-12).

---

## 2. In / Out of scope

### In

- Planejamento `specs/0045` + ADRs **0037** e **0038** aprovados.  
- Extensão do piloto de escrita: **somente** `routeros` + classe `vlan` (bridge VLAN filtering).  
- Playbooks catalogados ida + rollback; pré-check web+playbook; pós-check read-only.  
- Reuso do motor AWX Lab / governança 0043–0044.  
- `lab_class=lab_routeros_vlan`; faixa VLAN lab **3000–3010**.  
- UX: seletor de playbooks homologados (não UUID manual).

### Out

- Implementação de código/Compose/playbooks/nftables/credenciais/RB5009 neste W0.  
- Equipamento ou rede de **produção**.  
- Outros vendors/classes; LLM no caminho de escrita; cofre AWX; worker escrevendo.  
- WIP LLM/demo nesta branch.

---

## 3. Success criteria (SC)

| ID | Critério |
|----|----------|
| **SC-130** | Spec/plan/contratos/ADRs 0037–0038 + D-7-* registrados (W0). |
| **SC-131** | (pós-impl) Unidade: limite `(routeros,vlan)`, matching, códigos pré-check. |
| **SC-132** | (pós-impl) Isolamento org A/B. |
| **SC-133** | (pós-impl) E2E simulador RouterOS VLAN — **opcional** (D-7-03 B). |
| **SC-134** | (pós-impl) E2E RB5009 lab: **3 idas + 1 rollback** com evidência sanitizada. |
| **SC-135** | Zero segredo/IP de bancada em git, logs ou trilha. |

---

## 4. Decisões PM (D-7-xx) — ✅ APROVADAS (Ricardo, 2026-09-15)

| ID | Decisão |
|----|---------|
| **D-7-01** | **B** — abrir bancada RouterOS de laboratório, sem produção (ADR-0037). |
| **D-7-02** | `lab_class` = `lab_routeros_vlan`. |
| **D-7-03** | **B** — simulador opcional; evidência principal = RB5009. |
| **D-7-04** | Meta mínima: **3 idas + 1 rollback** verdes. |
| **D-7-05** | **B** — bridge VLAN filtering tagged/untagged; **não** só `/interface/vlan`. |
| **D-7-06** | HTTPS Basic Auth (`https_basic`) via HTTPS; username+password no OpenBao (emenda ADR-0038, B-034). |
| **D-7-07** | Rollback humano catalogado. |
| **D-7-08** | UI com seletor de playbooks homologados (não UUID manual). |
| **D-7-09** | Pré-check na web **e** no playbook. |
| **D-7-10** | Allowlist VLANs **3000–3010**, com pré-check de conflito + confirmação no plano. |
| **D-7-11** | nftables somente após autorização nomeada posterior. |
| **D-7-12** | WIP LLM/demo permanece em branch separada. |

ADRs **0037** e **0038** aprovados na mesma data.

---

## 5. Riscos / non-goals

### Riscos

- Misturar risco AWX + hardware — mitigado por ADR-0037 + faixa VLAN lab + rollback humano.  
- Confundir lab com produção — `lab_class` obrigatório; produção continua `alvo_nao_laboratorio`.  
- Pré-check fraco — bridge/tagged/conflito + faixa 3000–3010 fail-closed.  
- Gap `rollback_playbook_id` (T1225) — fechar em W2/W3.  
- nftables sem auth nomeada — proibido neste W0 (D-7-11).

### Non-goals

Produção, multi-vendor além de `routeros`/`vlan`, LLM como autor de mudança, cofre AWX,
worker escrevendo em equipamento, aplicação de firewall neste pacote.

---

## 6. Restrições citadas

| Fonte | O que constrange o 0045 |
|-------|-------------------------|
| **ADR-0020** | Allowlist em três camadas; lab ≠ produção. |
| **ADR-0032 / 0038** | Deny-by-default; `(routeros, vlan)` no piloto. |
| **ADR-0036 / 0037** | Sims herdados; bancada lab RouterOS emendada. |
| **Spec 0044** | Motor AWX real, catálogo tipado, quatro olhos, drift. |
| **Constitution I, V, VII** | Segredos, humano no circuito, isolamento. |

---

## 7. Próximo passo

1. ✅ W0 docs commitado.  
2. Autorização **explícita** de wave W1 (código/migração) — ainda não pedida.  
3. nftables / escrita RB5009: confirmações nomeadas quando o piloto rodar.
