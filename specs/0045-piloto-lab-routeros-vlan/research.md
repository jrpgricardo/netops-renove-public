# Research — Piloto lab RouterOS VLAN

**Data**: 2026-09-15 · **Spec**: `0045-piloto-lab-routeros-vlan`  
**Base**: `v6-awx-lab-execucao-governada`  
**Fontes**: ADRs 0032/0034/0036; specs 0043/0044; worker `devices/routeros.py`; UI Automação  
**Subagentes**: produto, RouterOS, AWX/Ansible, segurança, rollback, RBAC, testes, UX

---

## Achados de diagnóstico (lab atual vs main)

No host de demo observado antes deste planejamento (contexto):
- Migrações até **0042**; **0043/0044 ausentes** no PG do demo → sem binding/AWX instance.
- Catálogo vazio: 0 playbooks, 0 janelas, 0 limites, 0 backups.
- Código de execução exige motor AWX real (mock só em testes).
- UI de execute pede **UUID manual** de playbook.

Conclusão: “não funcional” não é só falta de RouterOS — é **lacuna de implantação do
Inc 6 no ambiente de demo** + ausência do piloto RouterOS. Este incremento planeja o
segundo; o primeiro continua sendo sincronizar 0043+ no ambiente (runbook operacional,
fora do escopo de *código* deste pacote, mas pré-requisito de piloto).

---

## Opções e recomendações

### Alvo de laboratório (emenda ADR-0036)

| Opção | Descrição | Recomendação |
|-------|-----------|--------------|
| A | Só simulador RouterOS novo | Fidelidade baixa; atrasa RB5009 |
| **B** | Simulador **opcional** + bancada RB5009 lab sob `lab_class` | **Recomendada** |
| C | Só RB5009 sem simulador | Gates CI/VM sem hardware ficam cegos |

### Inventário AWX (ADR-0034/0036)

| Opção | Descrição | Recomendação |
|-------|-----------|--------------|
| **A** | Host lógico estático + `extra_vars.target` = management_address pós pré-check | **Recomendada** — zero IP no git |
| B | Inventário dinâmico com IP | Viola “nada versionado”; rejeitada |
| C | SSH direto do worker | Viola ADR-0030 |

### Transporte de escrita

| Opção | Descrição | Recomendação |
|-------|-----------|--------------|
| **A** | REST RouterOS + Basic Auth (`https_basic`) via `ansible.builtin.uri` | **Recomendada** — paridade worker; doc MikroTik REST |
| B | community.routeros / SSH | Segundo canal; mais superfície |
| C | CLI livre / raw | Proibido (ADR-0034) |

### Rollback (ADR-0031)

| Opção | Descrição | Recomendação |
|-------|-----------|--------------|
| **A** | Compensação catalogada `state=absent` / DELETE por `vlan_id`; disparo **humano** no piloto | **Recomendada** |
| B | Rollback automático sempre | Maior risco no primeiro hardware |
| C | Só “desfazer manual fora do NetOps” | Quebra trilha |

---

## Contrato técnico RouterOS (rascunho)

### Parâmetros do playbook (`parameter_schema`)

Ver schema completo e códigos em `contrato-tecnico-routeros-vlan.md`.  
Resumo: modelo **aprovado** = **bridge-vlan** (`bridge`, `vlan_id` ∈ 3000–3010,
`tagged`/`untagged`, `state`). **Não** usar somente `/interface/vlan` (D-7-05 **B**).

### Pré-check — códigos propostos

| Código | Significado |
|--------|-------------|
| `routeros_acesso_admin_falhou` | REST/auth não prova acesso administrativo suficiente |
| `routeros_interface_ausente` | Interface pai inexistente |
| `routeros_bridge_ausente` | Bridge exigida inexistente (modelo bridge-vlan) |
| `routeros_vlan_id_invalido` | Fora de 1–4094 / reservado |
| `routeros_vlan_conflito` | vlan-id ou name colide com objeto existente de forma não idempotente |
| `routeros_host_identity_divergente` | Fingerprint TLS ≠ registrado |
| (+ herdados) | `alvo_fora_da_faixa`, `backup_ausente`, `fora_do_piloto`, `alvo_nao_laboratorio`, `awx_drift`, `motor_indisponivel`, `fora_da_janela`, `segregacao_funcoes` |

### Pós-check (somente leitura)

- GET `/rest/interface/bridge/vlan` — assert present/absent por `bridge`+`vlan-ids`+tagged/untagged.
- Proibido: PUT/PATCH/POST/DELETE no pós-check.

### MUST NOT (fora do piloto)

- Alterar identity, users, certificates, firewall filter, NAT, DHCP server, VPN, reboot,
  `/system reset`, scripts arbitrários, Winbox-only ops.

---

## Segurança

- OpenBao SoT; secret-bridge só no launch; `credential_injection` efêmero; `no_log`.
- Limite deny-by-default: ausência de linha `(routeros, vlan)` = negado.
- Lab RouterOS (**ADR-0039** C): `sod_policy=lab_rbac|strict` no plano (server-set, imutável);
  mesmo ator só sob `lab_rbac` + 3 permissões RBAC.
- `strict` (default fail-closed): SoD D-5-04 / D-5-B-02.
- Produção/risco alto: permanece `strict` / política futura de SoD reforçado.
- Auditoria na mesma TX; mascaramento por allowlist de campos.
- Nenhum IP/senha da RB5009 em fixtures, ADRs, playbooks versionados ou evidências git.

### Ações de auditoria (reuso + possíveis novas)

Reuso: `automation.plan.*`, `automation.execution.*`, `automation.vendor_limit.updated`,
`automation.inventory.binding.*`, `automation.execution.denied_lab`.  
Avaliar (D-7-09): `automation.precheck.routeros_*` agregado vs só `reason` no denied.

---

## RBAC

**Recomendação**: **não** criar permissões novas. Reusar células v3:
`automation.plan.*`, `automation.catalog.*`, `automation.vendor_limit.*`,
`automation.inventory.binding.*`, `automation.execution.*`, `automation.window.*`,
`automation.awx.health.read`.

Segregação de **pessoas** sob `sod_policy=strict` (D-5-B-02 / D-5-04).  
Isenção lab somente com `sod_policy=lab_rbac` (**ADR-0039** C).

Risco de rota morta: qualquer rota nova de pré-check RouterOS exposta sem célula na matriz.

---

## UX

Jornada: `/automacao` → criar → preview → submeter → outro usuário aprova → painel Executar
(playbook + janela) → status execução / rollback.

Gap crítico herdado: input UUID. **D-7-08 aprovado**: select de playbooks `homologado`
filtrados por plataforma do device — **não** UUID manual.

Mensagens: código HTTP + `code`; nunca valor de segredo ou trecho de REST autenticado.

---

## Testes (plano)

| Camada | O quê | Ambiente |
|--------|-------|----------|
| Unidade | parsing intenção; validateVendorLimit; códigos pré-check | Mac |
| Contrato | matriz + OpenAPI delta | Mac |
| Isolamento | org A não vê binding/execução B | VM |
| Integração | migrate 0045*; seed; launch com AWX lab / dublê controlado | VM |
| E2E sim | ida+rollback (se houver simulador) | VM |
| E2E HW | RB5009 lab — **só com confirmação explícita de uso do hardware** | Lab físico |
| Gates | typecheck, lint, unit, coverage fatia, gitleaks; coverage completo antes de merge | Mac/VM |

Não declarar SC-134 verde sem evidência real e autorização de uso da RB5009.

---

## Decisões PM (D-7-01…12) — **✅ APROVADAS** (Ricardo, 2026-09-15)

| ID | Tema | Decisão |
|----|------|---------|
| **D-7-01** | Bancada RouterOS lab | **B** — abrir bancada lab, sem produção (ADR-0037) |
| **D-7-02** | `lab_class` | `lab_routeros_vlan` |
| **D-7-03** | Simulador | **B** — opcional; evidência principal = RB5009 |
| **D-7-04** | Meta numérica | **3 idas + 1 rollback** verdes |
| **D-7-05** | Modelo VLAN | **B** — bridge VLAN filtering tagged/untagged; **não** só `/interface/vlan` |
| **D-7-06** | Auth | HTTPS Basic Auth (`https_basic`); username+password no OpenBao *(emenda ADR-0038, 2026-09-18 / B-034)* |
| **D-7-07** | Rollback | humano catalogado |
| **D-7-08** | UX playbook | seletor de homologados (não UUID) |
| **D-7-09** | Pré-check | web **e** playbook |
| **D-7-10** | Faixa VLAN | allowlist **3000–3010**, com pré-check de conflito + confirmação no plano |
| **D-7-11** | nftables | só após autorização nomeada posterior |
| **D-7-12** | WIP LLM/demo | branch separada |

Sugestões anteriores do time foram alinhadas a estas respostas (D-7-05 passou a **B**).

---

## Não-objetivos

- Ampliar vendors além de `routeros`+`vlan`.
- DPA/produção LLM.
- Autoaprovação, curinga `0.0.0.0/0`, segundo cofre AWX.

---

## Síntese dos subagentes (2026-09-15)

Convergência com o pacote já escrito; deltas a incorporar na implementação:

| Fonte | Achado a reter |
|-------|----------------|
| [Produto](7eca4aa4-c6f4-43aa-9459-fc785784cd52) | Brief em `PRODUCT-BRIEF.md`; 0045 reabre **B-029** sob D-6-09 |
| [RBAC](72b7082b-48ac-4ab5-960d-14b6c1faa4a1) | Zero ações novas; nomes canônicos `inventory.binding.*` / `catalog.*` |
| [UX](03410013-f290-4bb8-b0ad-a304ecc06e80) | Neste incremento: seletor playbook + mapa de códigos; wizard depois |
| [AWX](e1c58589-eec0-4d25-89b7-22be5a0dec4b) | IDs `lab-routeros-vlan` / `lab-routeros-vlan-rollback`; host lógico; IP só runtime |
| [Segurança](9174228b-2943-43de-b150-89b75c706f40) | SR em `docs/apresentacao/sr-piloto-routeros-vlan-seguranca.md` |
| [Rollback](ed3e7312-2e9e-46ac-82a6-7c3b628383bd) | **Gap**: `dispararRollback` ainda lança `original.playbook_id`, **não** resolve `rollback_playbook_id` — W2/W3 deve fechar (D-7-07 + task) |
| [Lab/sync](ac31531e-9478-4560-8550-f6064aec7eb1) | Web no `.84` é imagem baked-in: sync com `DEST` explícito + **rebuild** `web` (não basta recreate para código) |
| [QA](a7e2c313-622c-4db8-acf6-68738849436d) | Matriz completa em `test-plan.md`; RB5009 não verde sem VM+auth HW; SC-119 vs SC-133 a decidir |
| [RouterOS](f2e2a89d-9850-4c00-8672-1610efae3116) | Contrato bridge-vlan; **D-7-05 B** alinhado |

### Task adicional (bloqueante pós D-7)

- [ ] T1225 [I] Launch de rollback via `rollback_playbook_id` (não só `extraVars.rollback` na ida)
