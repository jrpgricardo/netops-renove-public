# Checklist operacional — escrita VLAN nó IOS-XE CML (**SC-CML-IOSXE-W** · F2)

**Incremento (F1 concluído)**: `0046-lab-cml-iosxe-leitura` · **Gate F2**: **`SC-CML-IOSXE-W`**  
**Backlog**: **B-038** · **Escopo produto**: par `(cisco_ios_xe, vlan)` · **`lab_class`**: `lab_cml_iosxe_vlan`  
**Pré-requisito RO**: gate **`SC-CML-IOSXE-R`** (`pass` documentado — **≠** este gate)  
**Design F1**: `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`  
**Plano F2 (FR)**: `docs/reports/2026-09-22-f2-cml-iosxe-vlan-spec.md`  
**Template evidência**: `docs/ops/evidence/f2-cml-iosxe-vlan-TEMPLATE.md`

> **Governança / preparação (Agent A F2).** Este arquivo **não** autoriza I/O no nó IOS-XE,
> apply de allowlist WRITE, launch AWX, criação de alias WRITE nem marcar **SC-CML-IOSXE-W**
> como `pass`. **Nenhum** passo deste checklist substitui auth de sessão escrita datada.

---

## Distinções permanentes (fail-closed)

| Gate / artefato | Papel |
|-----------------|--------|
| **SC-CML-R** | Guarda-chuva F1 controller CML |
| **SC-CML-IOSXE-R** | Leitura RO nó (`show version`, discovery) — **pré-requisito** |
| **SC-CML-IOSXE-W** | Escrita VLAN lab no **nó** IOS-XE — **este checklist** |
| **SC-134 / SC-134-R** | RouterOS RB5009 — **proibido** na mesma janela |
| **SC-FTG-R / Forti F2** | Appliance `.86` — **serializar** I/O autenticado |
| **SC-119** | AWX real genérico — **≠** gate deste piloto |

**Controller CML ≠ nó IOS-XE.** Launch VLAN aponta para device NetOps `cisco`/`ios-xe` (`iosxe-ro-lab` ou sucessor), **nunca** `platform_id=cml` como destino de mutação VLAN.

---

## 1. Escopo autorizado

| Item | Valor |
|------|--------|
| Operação | Criar / remover VLAN L2 lab no nó IOS-XE dentro do CML |
| Par catálogo | `(cisco_ios_xe, vlan)` |
| `lab_class` | **`lab_cml_iosxe_vlan`** — **≠** `lab_routeros_vlan` |
| `sod_policy` | **`strict`** (ADR-0039 opção C) — **`lab_rbac` proibido** para CML/IOS-XE |
| Faixa **`vlan_id` lab** | **`3100`–`3110` inclusive** (ver §2) |
| Meta sessão | **3 idas verdes + 1 rollback** humano catalogado (espelho D-7-04 / postura SC-134) |
| VMs autorizadas (conceito) | NetOps `.82` (web, cofre, worker pré/pós) · AWX Lab `.81` (único writer HTTPS HW quando homologado) · lab `netops-cml-free` `.85` (topologia CML — **sem** SSH Ubuntu no hypervisor como writer) |
| VMs / alvos **proibidos** | Produção · RB5009 fora de janela SC-134 dedicada · Forti `.86` I/O autenticado paralelo · `netops-integration` `.80` testes pesados simultâneos com `.81` · reutilizar faixa RouterOS **3000–3010** |

**Fora de escopo F2 (abortar se pedido):** NAT, rotas, ACLs amplas, VTP/STP global, alteração CML (start/stop nó, edit lab), FortiOS policy, VLAN 1, trunks de infra, qualquer CIDR allowlist amplo.

---

## 2. Faixa VLAN lab **3100–3110** (D-CML-06)

| Decisão | Justificativa |
|---------|----------------|
| **Não** usar **3000–3010** | Reservada ao piloto RouterOS (**D-7-10** / `lab_routeros_vlan` / SC-134). **D-CML-06**: não copiar faixa RouterOS sem decisão explícita — aqui a decisão é **faixa exclusiva**. |
| **3100–3110** | Bloco numérico **adjacente** ao lab RouterOS (facilita memória operacional “31xx = CML IOS-XE”) **sem overlap** com 3000–3010. |
| Evitar **1**, **1002–1005**, faixas prod | VLAN 1 / reservadas Cisco / VLANs de infra do site — **fora** do piloto. |
| Pré-check estrutural | Plano com `vlan_id` ∉ **[3100, 3110]** → **aborto P2** (fail-closed). Conflito com VLAN existente no nó → aborto. |

**Nota implementação:** o playbook catalogado `lab_iosxe_vlan.yml` hoje alvo **simulador HTTP** (ADR-0036). Sessão **SC-CML-IOSXE-W** exige playbook **HW** homologado para nó real + pré-check de faixa — **bloqueador** até incremento de catálogo (ver §10).

---

## 3. SoD **`strict`** (não herdar RouterOS)

| Regra | Detalhe |
|-------|---------|
| `sod_policy` | **`strict`** fixo server-side para `lab_cml_iosxe_vlan` — cliente **não** envia |
| **`lab_rbac`** | **Proibido** — exceção ADR-0039 só para `lab_routeros_vlan` / SC-134 |
| Pessoas | Solicitante ≠ aprovador ≠ executor (quando três papéis distintos existirem) |
| Credenciais | **`cml-iosxe-lab-ro`** retida para RO · **`cml-iosxe-lab-write`** distinta para escrita — **≠** reusar RO |
| Sessões | Auth **escrita** datada **≠** auth leitura SC-CML-IOSXE-R |

Microcopy de referência: backlog **B-043b** · `docs/runbooks/f1-formulario-abertura-cml-forti.md`.

---

## 4. Pré-condições (bloquear I/O se qualquer falhar)

### 4.1 F1 / identidade / feature set L2

- [ ] **SC-CML-IOSXE-R** `pass` no **candidato L2** (≠ obrigar reuso de `iosxe-ro` IOL-XE router)
- [ ] Device candidato `validationState=validated` · host identity **known** (SSH)
- [ ] **Feature set:** tag `cml_iosxe_vlan_l2_capable` após prova RO `show vlan`/`vlan` — ver `SAFE_TO_TAG_CAPABLE` em `docs/ops/evidence/cml-iosxe-l2-unlock-decision-20260922.md`
- [ ] **Proibido** lançar F2 VLAN em device com `feature_set:iol-xe` / `cml_iosxe_vlan_l2_unsupported` (ex.: `iosxe-ro-lab`) — bloqueio fail-closed `feature_set_nao_suporta_operacao`
- [ ] Alias **`cml-iosxe-lab-ro`** ativo — **sem** usar RO no launch WRITE
- [ ] Alias **`cml-iosxe-lab-write`** provisionado (OpenBao) — binding **temporário** só na janela F2
- [ ] Rede gestão dedicada + IP do candidato alocado (checklist `cml-iosxe-l2-candidate-mgmt-allocation.md`) — **sem** LAN admin / NAT / System Bridge
- [ ] Capacidade CML: slot adicional **sem** alterar lab `netops-iosxe-ro` / `iosxe-ro`

### 4.2 Governança / serialização

- [ ] Auth sessão **escrita** F2 datada (distinta de RO) — template espelhar postura SC-134 / formulário F2 quando existir
- [ ] Janela UTC nomeada · backup offline nó lab evidenciado (stub sanitizado — sem config dump no git)
- [ ] Sem overlap: **SC-134 WRITE**, **SC-FTG-R** autenticado, **SC-CML-IOSXE-R** allowlist RO re-aplicada na mesma janela
- [ ] Declaração explícita VMs autorizadas vs proibidas (topologia: `docs/runbooks/topologia-vms-netops.md`)
- [ ] Decisão PM **nomeada** para allowlist WRITE F2 (elevar decisão allowlist CML nó — distinta de SC-CML-IOSXE-R `:22`)

### 4.3 Técnico (pré-voo — sem launch)

- [ ] `lab_class=lab_cml_iosxe_vlan` no plano · `sod_policy=strict` confirmado na leitura do plano
- [ ] `vlan_id` planejado ∈ **3100–3110** · nome VLAN lab não colide com infra
- [ ] Playbook **HW** homologado (hash em `CONTENT_HASHES.md`) para **nó real** — **≠** simulador `:8490` / HTTP-only
- [ ] Rollback catalogado (`rollback_iosxe_vlan.yml` ou equivalente HW) com hash registrado
- [ ] Pré-check GET worker `.82` (D-C-05 A) · pós-check espelhado
- [ ] Sessão API escrita server-side (T1265 pattern) **após** pré-voo · **antes** do 1º launch
- [ ] Live precheck env+sessão — sem dump REST bruto em evidência

---

## 5. Execução (somente após §4 verde + PM)

Ordem conceitual — **não executar** nesta fase de preparação:

1. Apply allowlist WRITE temporária (host `.82` + `.81` + app layer) — tags **distintas** de `netops-cml-iosxe-r:*` e `netops-sc134*`
2. Criar/revocar sessão escrita API
3. Três idas: VLAN lab em faixa **3100–3110** via AWX `.81` → nó IOS-XE
4. Uma compensação rollback catalogada
5. Pós-check worker `.82`
6. **Trap cleanup**: remove allowlist · revogar sessão · confirmar tags **0**

**Origem escrita:** somente AWX Lab `.81` (HTTPS 443 + `extra_vars.target` runtime — **nunca** target em git).  
**Worker `.82`:** pré/pós-check RO — **não** mutação direta CLI.

---

## 6. Pós-condições e evidência

- [ ] Evidência copiada de `f2-cml-iosxe-vlan-TEMPLATE.md` → `f2-cml-iosxe-vlan-YYYYMMDD.md`
- [ ] `resultado=pass|fail|aborted` — **não** marcar `pass` sem 3+1 verdes documentados
- [ ] `allowlist_status=removed` · `cleanup_confirmed=sim` · contagem tags iptables (números only)
- [ ] `mutation_observed` coerente com tentativas
- [ ] Zero segredo / IP sensível / FP completo / `.env` no git

---

## 7. Rollback e aborto

| Cenário | Ação |
|---------|------|
| Pré-check fail (faixa VLAN, SoD, alias WRITE ausente) | **Aborto** — sem launch |
| Ida parcial / divergência pós-check | Parar sequência · rollback catalogado · investigar |
| Interrupt operador | Trap cleanup allowlist + revogar sessão |
| Falha allowlist cleanup | **Fail-closed** — não encerrar gate como `pass` |
| Pedido fora faixa 3100–3110 | **Aborto** — escalar PM se exceção necessária (nova ADR/decisão) |

Abortos P2: reutilizar matriz de `docs/runbooks/sc134-abortos-p2-checklist.md` **adaptada** (VLAN range CML, strict SoD, sem RouterOS).

---

## 8. O que **não** fazer neste gate

- I/O IOS-XE durante prep governança (Agent A)
- Reusar gate ID **SC-CML-IOSXE-R** para escrita
- Aplicar `sod_policy=lab_rbac`
- Usar `lab_routeros_vlan` ou VLAN **3000–3010**
- Playbook simulador HTTP como substituto HW no nó CML
- Misturar Forti `.86` ou SC-134 RouterOS na mesma janela
- Declarar **SC-CML-IOSXE-W** `pass` sem alias WRITE + catálogo HW + 3+1

---

## 9. Estado factual (prep F2 · 2026-09-22)

| Item | Estado |
|------|--------|
| SC-CML-IOSXE-R | **PASS** (`b038-f1-cml-iosxe-20260922.md`) |
| SC-CML-IOSXE-W | **Não iniciado** — prep documental apenas |
| Device | `iosxe-ro-lab` validado · HI confirmada |
| Alias RO | `cml-iosxe-lab-ro` ativo |
| Alias WRITE | **`cml-iosxe-lab-write`** — **PENDING** (Agent C) |
| Allowlist RO | Removida pós-R (`cleanup_confirmed`) |
| Playbook HW nó real | **PENDING** catálogo / ADR-0034 |

---

## 10. Referências

- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md` §3.1 F2
- `docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md` §4.4 SoD
- `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md` (RO — **≠** WRITE)
- `docs/runbooks/checklist-sessao-sc-134.md` (padrão 3+1 dual-VM — **≠** alvo RouterOS)
- `deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md`
- Backlog **B-038**
