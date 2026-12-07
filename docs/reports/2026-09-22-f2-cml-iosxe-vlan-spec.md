# FR — F2 escrita VLAN IOS-XE CML (prep governança)

**Data:** 2026-09-22 · **Backlog:** B-038 · **Agente:** A (F2 governance)  
**Incremento F1:** `specs/0046-lab-cml-iosxe-leitura` (leitura — **não** expandir escopo F1)  
**Gate F2 proposto:** **`SC-CML-IOSXE-W`** (distinto de **`SC-CML-IOSXE-R`**)  
**Estado:** prep documental · **SC-CML-IOSXE-W não PASS**

> Spec 0046 permanece **F1-only**. Este relatório registra requisitos funcionais de F2 para
> rastreabilidade até incremento formal (ex. `0048-*` ou extensão PM de 0046).

---

## Contexto factual (pós F1 nó)

| Item | Estado |
|------|--------|
| SC-CML-IOSXE-R | **PASS** — `docs/ops/evidence/b038-f1-cml-iosxe-20260922.md` |
| Device | `iosxe-ro-lab` · validate + discovery RO |
| Host identity | Confirmada (anti-TOFU SSH) |
| Alias RO | `cml-iosxe-lab-ro` ativo |
| Rede gestão | Day-0 dedicada aplicada · allowlist RO removida pós-sessão |
| F2 I/O | **Não iniciado** |

---

## FR-F2-01 — Gate e identidade

- ID de gate **`SC-CML-IOSXE-W`** — nunca reutilizar SC-CML-IOSXE-R nem SC-CML-R para escrita VLAN.
- Sub-alvo evidência: `cml_sub_alvo=iosxe_node`.
- Pré-requisito duro: evidência RO PASS + device `validated`.

## FR-F2-02 — Par produto e classificação lab

| Campo | Valor |
|-------|--------|
| Par | `(cisco_ios_xe, vlan)` |
| `lab_class` | **`lab_cml_iosxe_vlan`** |
| `sod_policy` | **`strict`** — **proibido** `lab_rbac` (ADR-0039; exceção só RouterOS) |

## FR-F2-03 — Faixa VLAN exclusiva (D-CML-06)

| Faixa | Uso |
|-------|-----|
| **3000–3010** | **Proibida** — reservada RouterOS SC-134 (**D-7-10**) |
| **3100–3110** | **Proposta F2** — bloco adjacente sem overlap; evita VLAN 1 / infra / prod |

Pré-check estrutural deve recusar IDs fora de 3100–3110 fail-closed.

## FR-F2-04 — Credenciais

| Alias | Papel |
|-------|--------|
| `cml-iosxe-lab-ro` | RO — retida; não no launch WRITE |
| `cml-iosxe-lab-write` | WRITE distinta — **PENDING** provisionamento (Agent C) |

## FR-F2-05 — Meta operacional

- **3 idas verdes + 1 rollback** catalogado (postura alinhada a D-7-04 / SC-134).
- Auth sessão **escrita** datada, distinta da leitura F1.
- Serialização: sem SC-134 WRITE RouterOS · sem SC-FTG-R autenticado paralelo na mesma janela.

## FR-F2-06 — VMs e fronteira AWX

- Pré/pós-check: worker NetOps **`lab-a` (`.82`)**.
- Launch mutação: **AWX Lab `netops-e2e-lab` (`.81`)** HTTPS 443 HW — quando catálogo homologado existir.
- CML `.85`: topologia/orquestração — **não** substituir fronteira AWX/worker.

## FR-F2-07 — Artefatos de governança (esta entrega)

| Artefato | Path |
|----------|------|
| Checklist operacional | `docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md` |
| Template evidência | `docs/ops/evidence/f2-cml-iosxe-vlan-TEMPLATE.md` |
| Backlog B-038 | atualizado — F2 prep started, não PASS |

---

## Lacunas / incremento futuro (não bloqueiam prep docs)

1. **Playbook HW nó real** — `lab_iosxe_vlan.yml` atual = simulador HTTP (ADR-0036); F2 exige homologação HW + hashes novos.
2. **Catálogo / ADR-0034** — entrada `lab_cml_iosxe_vlan` + JSON Schema com faixa 3100–3110.
3. **Allowlist WRITE F2** — script/runbook espelhando dual-VM (≠ `netops-cml-iosxe-r:*` :22 RO).
4. **Alias WRITE** — `cml-iosxe-lab-write` (Agent C).
5. **Spec formal incremento** — PM pode escolher novo pacote vs extensão 0046; FRs acima servem de base.

---

## Fora de escopo F2

FortiOS policy F2 · RouterOS VLAN · mutação controller CML · NAT/rotas/VPN · produção · merge/push automático.

---

## Rastreabilidade

- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md` §3.1  
- `docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md`  
- ADR-0039 (`sod_policy`) · D-CML-06 (faixa VLAN)
