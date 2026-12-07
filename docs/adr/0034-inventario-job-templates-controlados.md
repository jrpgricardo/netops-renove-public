# ADR-0034 — Inventário e job templates controlados

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-13
**Data de proposta**: 2026-09-13 · **Data de aprovação**: 2026-09-13
**Escopo**: Incremento 6 / AWX Real (lab)
**Origem**: spec `0044-automacao-governada-awx-real`; ADR-0029 regra 2; D-5-B-05; D-5-B-06

---

## Contexto

O catálogo NetOps (`automation_playbook`) já mapeia 1:1 para `awx_job_template_id`. Com AWX
real, o risco novo é **drift**: template órfão no AWX, playbook alterado no project sem nova
versão no catálogo, ou inventário que inclui host de produção.

Três políticas de SoT:

**Opção A — NetOps é SoT do catálogo**; AWX é só engine:
- Publicação exige hash do conteúdo Ansible + id do template já existente.
- Gate de alinhamento recusa launch se template sumiu, hash divergiu ou host não é lab.
- Inventário AWX é **estático e versionado**, só simuladores.

**Opção B — Web cria/atualiza templates via API AWX**:
- Conveniente; a aplicação vira controlador do AWX (superfície maior, mais segredo de API).

**Opção C — AWX é SoT**:
- Operador publica no AWX; NetOps só “descobre”. Quebra D-5-B-05 (publish só
  `admin_plataforma` no produto) e a trilha de catálogo.

---

## Decisão (aprovada)

Adotar **Opção A** — aprovada com D-6-03 **A**, D-6-04 **A** e D-6-07 **A**
(PM Ricardo, 2026-09-13).

Regras:

1. Job template fora de `automation_playbook` **ativo** → `playbook_nao_catalogado`.
2. Hash divergente ou template ausente → `awx_drift`; zero launch.
3. Host sem `lab_class` homologada → `alvo_nao_laboratorio` (camada **acima** da allowlist
   de destino: mesmo IP autorizado de produção não passa neste incremento).
4. Playbooks Ansible do piloto: somente `cisco_ios_xe`/`vlan` e `fortios`/`firewall_policy`.
5. Sem módulo `raw`/`cli` livre; parâmetros só pelo JSON Schema do catálogo.
6. Nova versão de playbook = nova linha de catálogo (já é a regra de `version` no Corte B).
7. Quem homologa conteúdo Ansible: `admin_plataforma` (D-5-B-05 + D-6-07).

---

## Catálogo operacional inicial (conteúdo, não IPs)

| Slug proposto | Plataforma | Classe | Efeito permitido | Rollback |
|---------------|------------|--------|------------------|----------|
| `lab-iosxe-vlan` | `cisco_ios_xe` | `vlan` | criar/remover VLAN (id, name, state) | playbook inverso catalogado |
| `lab-fortios-fw-policy` | `fortios` | `firewall_policy` | criar/desabilitar policy tipada | playbook inverso catalogado |

Fora do schema de piloto: roteamento, ACL genérica, `any/any/all` sem campo de risco,
SNMP community, usuários, firmware.

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — NetOps SoT + inventário estático (**escolhida**) | Drift detectável; alinhado ao RBAC | Operação exige realinhar à mão |
| B — Web provisiona AWX | Menos passo manual | Superfície de API AWX ampla |
| C — AWX SoT | Familiar a quem já opera Tower | Foge do catálogo e da trilha |

---

## Decisões PM vinculadas

| ID | Tema | Estado |
|----|------|--------|
| D-6-03 | Inventário AWX (estático só simuladores) | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-04 | SoT catálogo ↔ template (NetOps SoT + gate de drift) | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-07 | Quem homologa playbook Ansible (`admin_plataforma`) | **Aprovado A** (PM Ricardo, 2026-09-13) |

---

## Consequências (aprovadas)

- Tabelas de binding de inventário e de alinhamento (ver `data-model.md`).
- Contrato v3: `GET .../alinhamento`, códigos `awx_drift` e `alvo_nao_laboratorio`.
- Project Git do AWX **sem segredos**; só playbooks homologados.

---

## Rastreabilidade

- Spec `0044` FR-112…118, SC-112, SC-113
- ADR-0029, ADR-0032, D-5-B-05, D-5-B-06
