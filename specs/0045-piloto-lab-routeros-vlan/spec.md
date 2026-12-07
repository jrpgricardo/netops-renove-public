# Feature Specification: Piloto lab RouterOS VLAN (RB5009)

**Status**: ✅ APROVADO PARA IMPLEMENTAÇÃO — PM Ricardo, 2026-09-15 (D-7-01…12)  
**Data**: 2026-09-15 · **Atualizado**: 2026-09-17 · **Versão**: 1.1  
**Branch**: `feature/routeros-vlan-lab`  
**Base**: tag `v6-awx-lab-execucao-governada` (`b2c4018` em `main`)  
**Dependência**: Incremento 6 / AWX Lab (`specs/0044-automacao-governada-awx-real/`) **integrado**  
**Artefatos**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`,
`tasks.md`, `test-plan.md`, `fase-b-leitura-rb5009.md`, `contrato-tecnico-routeros-vlan.md`,
`PRODUCT-BRIEF.md`, `contracts/permission-matrix.md`,
`contracts/api-automacao-governada-v3-routeros-delta.md`,
`checklists/requirements.md`, `checklists/quality.md`, `checklists/fase-b-leitura.md`,
ADRs **0037** e **0038** (**✅ Aprovados**, PM Ricardo, 2026-09-15; emenda planejamento
Fase B leitura em ADR-0037 = **✅ APROVADA**, PM Ricardo, 2026-09-17);
**ADR-0039** (**✅ Aprovado**, 2026-09-18) — `sod_policy` imutável (`lab_rbac` \| `strict`) no plano

> **W0 (planejamento) concluído.** Implementação (W1+) ainda **não** autoriza: código de
> produto, playbooks executáveis, nftables/firewall (D-7-11), allowlists de host,
> credenciais reais, alteração na RB5009 — só após waves explícitas e, para HW/firewall,
> confirmações nomeadas.

---

## Visão

Estender a automação governada de laboratório do Incremento 6 para o **primeiro caso de
escrita tipada em RouterOS**, usando a **RB5009 como hardware de bancada de lab**
(não produção), com o mesmo circuito humano já exigido pelo Corte B / AWX Lab:

intenção → plano (`sod_policy` server-set) → aprovação RBAC se `lab_rbac` → janela → pré-check → AWX
catalogado → pós-check somente leitura → rollback catalogado → auditoria fail-closed.

O Copiloto permanece **somente consulta** (ADR-0023). LLM não dispara escrita.

---

## Motivação (por que agora)

O AWX Lab em `v6` já governa execução contra **simuladores** (`cisco_ios_xe`/`vlan`,
`fortios`/`firewall_policy`). O inventário de produto já cadastra MikroTik/`routeros`
(leitura). Sem o par de escrita `(routeros, vlan)`, o fluxo Automação não consegue
propor/executar VLAN na bancada — a demo de intenção NL → equipamento fica incompleta.

ADR-0036 **Opção A** (só simuladores) bloqueia hardware até critérios + decisão PM
**nova e nomeada**. Este incremento **é** essa conversa formal: abrir **bancada lab
RouterOS** sob `lab_class` dedicada, sem abrir produção.

---

## User stories

### US-R0 — Fase B: leitura RB5009 (pré-escrita)
**Como** operador/PM, **quero** cadastrar a RB5009 de lab, validar HTTPS REST com
credencial `https_basic` somente leitura, confirmar fingerprint TLS e obter discovery sanitizada,
**para** provar que o alvo é bancada lab **antes** de qualquer escrita AWX.

**Aceite** (resumo; detalhe em `fase-b-leitura-rb5009.md` / SC-134-R):
- Cadastro lab + credencial RO (`https_basic`) no OpenBao; validate + `host_identity.confirm`.
- Discovery via GET `/rest/system/resource` (modelo, versão, serial, uptime).
- Zero PUT/PATCH/DELETE; zero apply nftables; evidência sem IP/senha REST.
- Auth de sessão **leitura** distinta da auth de **escrita** (D-B-01).
- SC-134-R **bloqueia** T1241; **não** conta para meta 3+1 (D-7-04).

### US-R1 — Propor VLAN de teste em RouterOS lab
**Como** engenheiro, **quero** descrever em linguagem natural a criação/remoção de uma
VLAN de teste em um dispositivo `routeros` de lab, **para** obter um plano estruturado
revisável (sem escrita imediata).

**Aceite**:
- Plano com `command_class` implícita `vlan`, parâmetros tipados bridge-vlan
  (`vlan_id` ∈ 3000–3010, `name`, `bridge`, `tagged`/`untagged`, `state`).
- Preview operacional sem config bruta nem segredo.
- Conflitos *error* impedem submissão; *warning* exigem ciência.

### US-R2 — Aprovar conforme `sod_policy`
**Como** operador com `automation.plan.approve`, **quero** aprovar/reprovar o plano de VLAN lab,
**para** registrar `approved_by` (pode ser o mesmo `created_by` **somente** se
`sod_policy = lab_rbac` — **ADR-0039** opção C).

**Aceite**: se `strict` → SoD atual (`auto_aprovacao_negada`); se `lab_rbac` → mesmo ator ok com
permissão; TTL 48 h; cliente não define `sod_policy`.

### US-R3 — Executar playbook tipado
**Como** usuário com `automation.plan.execute`, **quero** executar o plano aprovado via playbook
homologado `routeros`/`vlan`, **para** aplicar a VLAN na RB5009 de lab sob todas as guardas.

**Aceite**: se `lab_rbac` e o criador tem execute → permitido; se `strict` → `executed_by` ≠
`created_by`; pré-check/janela/allowlist/backup/limites/rollback intactos; sem token AWX na UI.

### US-R4 — Pré-check de segurança operacional
**Como** plataforma, **quero** recusar execução se bridge/interface/VLAN ID/conflito/
acesso admin falharem, **para** não escrever estado inválido.

**Aceite**: códigos de falha estáveis (ver research); fail-closed; auditado.

### US-R5 — Pós-check e rollback
**Como** operador, **quero** pós-checagem somente leitura e rollback catalogado,
**para** confirmar convergência e reverter a VLAN de teste.

**Aceite**: pós-check só GET/REST read; rollback = playbook compensatório catalogado.

### US-R6 — Evidência de piloto
**Como** PM, **quero** evidência sanitizada de simulador (quando existir) e de hardware
lab, **para** decidir convergência sem vazar segredo/IP em git.

---

## Escopo

### Dentro
- Par piloto `(routeros, vlan)` em limite deny-by-default e catálogo.
- `lab_class=lab_routeros_vlan` (D-7-02); bancada lab sem produção (D-7-01 **B**).
- **Fase B (US-R0 / SC-134-R)**: cadastro + validate HTTPS REST + fingerprint + discovery
  somente leitura na RB5009 lab — pré-requisito de T1241; ver `fase-b-leitura-rb5009.md`.
- Playbook tipado ida + rollback bridge-vlan (especificados; implementação em waves posteriores).
- Pré-check web **e** playbook: bridge, tagged/untagged, vlan_id ∈ 3000–3010, conflito,
  acesso administrativo; camadas ADR-0020; backup recente; binding lab; alinhamento AWX;
  limite vendor.
- Pós-check somente leitura; rollback humano catalogado.
- Aprovação/execução gated por **`sod_policy`** (**ADR-0039** C): `lab_rbac` permite mesmo ator
  com as 3 permissões; `strict` mantém SoD; campo imutável, só servidor na criação.
- Auditoria fail-closed; OpenBao + secret-bridge HTTPS (`https_basic` para RouterOS REST); host identity.
- Plano de testes: simulador **opcional**; leitura RB5009 (SC-134-R); evidência principal de
  escrita = RB5009 lab (meta 3+1).
- UX: seletor de playbooks homologados (não UUID manual).

### Fora
- Produção / clientes reais.
- Outras classes RouterOS (bridge full, firewall filter, DHCP, NAT, WireGuard…).
- Modelo só `/interface/vlan` (D-7-05 rejeitou).
- Copiloto escrevendo no equipamento; tool-use livre; LLM no caminho de execução.
- Alteração de Constitution / reabrir ADR-0010 (worker sem PG/Bao/AWX).
- Aplicar nftables / firewall de host (D-7-11 — autorização nomeada posterior).
- WIP LLM/demo nesta branch (D-7-12).
- Implementação neste pacote de planejamento (W0).
- Fase B: PUT/PATCH/DELETE na RB5009; confusão auth leitura↔escrita; aplicar allowlist sem D-7-11.
---

## Critérios de sucesso

| ID | Critério |
|----|----------|
| SC-130 | Spec/plan/contratos/ADRs 0037–0038 + D-7-* registrados (W0) |
| SC-131 | (pós-impl) Unidade: limite `(routeros,vlan)`, matching de intenção, códigos pré-check |
| SC-132 | (pós-impl) Isolamento org A/B em binding, limites, execução |
| SC-133 | (pós-impl) E2E simulador RouterOS VLAN ida+rollback — **opcional** (D-7-03 B) |
| SC-134-R | (pós-impl / Fase B) Leitura RB5009: cadastro + validate HTTPS REST + fingerprint + discovery + evidência sanitizada + revoke planejado — **bloqueia T1241**; **não** conta como 3+1 |
| SC-134 | (pós-impl / Fase C) E2E hardware RB5009 lab: **3 idas + 1 rollback** com evidência sanitizada — só após SC-134-R + auth escrita |
| SC-135 | Zero segredo/IP de bancada em git, logs de aplicação ou trilha |

---

## Dependências

| Artefato | Estado |
|----------|--------|
| `v6-awx-lab-execucao-governada` | Base da branch |
| ADRs 0028–0032, 0033–0036 | Aprovados — emendar só com ADR novo |
| ADR-0020 / 0016 / 0019 | Destino, secret-bridge, host identity |
| Corte B + AWX Lab código | Já em `main` |
| Simulador RouterOS VLAN write | **Opcional** (D-7-03 B); não bloqueia piloto HW |
| RB5009 lab | Hardware externo; fora do Compose versionado; evidência principal |

---

## Decisões PM

**✅ D-7-01…12 aprovadas** (PM Ricardo, 2026-09-15). Ver `research.md`.

**✅ D-B-01…10 aprovadas** (PM Ricardo, 2026-09-17). Ver `fase-b-leitura-rb5009.md` §11.  
Emenda ADR-0037 (SC-134-R) = **✅ APROVADA** (D-B-07 **A**). W4-B **READ only** autorizado em
`lab-a` (D-B-01 **A** / D-B-04 **A**). D-B-06 **B** diferiu GETs bridge/port/vlan
ao W4-C. D-B-09 **A** retém credencial RO até o fim do piloto. SC-134-R permanece gate
obrigatório antes de T1241.

nftables (D-7-11) e escrita na RB5009 exigem confirmações nomeadas adicionais
(auth de sessão **escrita** distinta da de leitura).

---

## Rastreabilidade

- Constitution I, V, VII  
- PRD NetOps MVP § escrita / humano no circuito  
- Specs 0043, 0044  
- ADRs 0020, 0023, 0028–0036  
- ADRs **✅ 0037** (bancada RouterOS lab), **✅ 0038** (pré-check RouterOS vlan)
