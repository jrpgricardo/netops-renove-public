# ADR-0037 — Bancada RouterOS de laboratório como alvo executável

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-15 (D-7-01 **B**, D-7-02, D-7-03 **B**, D-7-04)  
**Data de proposta**: 2026-09-15 · **Data de aprovação**: 2026-09-15  
**Escopo**: Incremento 0045 / Piloto lab RouterOS VLAN  
**Origem**: emenda a ADR-0036; pedido PM bancada RB5009; Constitution V  
**Arquivo legado de rascunho**: substituído por esta versão aprovada

---

## Contexto

ADR-0036 fixou **Opção A**: só simuladores
(`simulador_iosxe_vlan`, `simulador_fortios_policy`). Critérios para abrir conversa
sobre hardware foram definidos (SC-119/120, D-6-11). Emenda 2026-09-18: Autonomia de
Laboratório para RB5009 lab (sem aprovações PM repetitivas; produção fora).

O produto precisa de um primeiro caso de escrita em MikroTik RouterOS na **RB5009 de
bancada lab**, sem abrir produção.

---

## Opções

| Opção | Descrição |
|-------|-----------|
| A | Manter só simuladores; adiar RB5009 |
| **B** | Acrescentar `lab_class` de **bancada lab RouterOS** (não produção) |
| C | Tratar RB5009 como produção piloto |

---

## Decisão (aprovada)

Adotar **Opção B** (D-7-01 **B**):

1. `lab_class` ∈ {`simulador_iosxe_vlan`, `simulador_fortios_policy`, **`lab_routeros_vlan`**}
   (D-7-02). Simulador RouterOS VLAN write permanece **opcional** (D-7-03 **B**);
   evidência principal do piloto = hardware RB5009 lab.
2. Produção continua `alvo_nao_laboratorio` mesmo com allowlist.
3. Inventário AWX: host **lógico**; endereço só em `extra_vars` pós pré-check (nunca no git).
4. Nenhum IP/senha/hostname de bancada em artefatos versionados.
5. Uso da RB5009 **de laboratório** sob Autonomia de Laboratório (`CLAUDE.md`) — sem
   aprovações PM repetitivas; produção / alvo não declarado permanece proibido.
6. Meta mínima do piloto (D-7-04): **3 idas + 1 rollback** verdes.
7. nftables / allowlist de host: sob Autonomia de Laboratório, allowlists **temporárias**
   `/32:443` + trap são permitidas no lab; CIDR amplo / produção continuam proibidos.

Esta decisão **emenda** a regra 1 da ADR-0036 para incluir `lab_routeros_vlan`
como alvo lab executável. Produção permanece fora.

---

## Consequências

- Migração de CHECK em `automation_inventory_binding`.
- SC-134 (E2E RB5009) é o critério principal; SC-133 (simulador) opcional.
- WIP LLM/demo permanece em branch separada (D-7-12).

---

## Emenda de planejamento — Fase B leitura (2026-09-17)

Status: ✅ **APROVADA** — PM Ricardo, **2026-09-17** (D-B-01…10; D-B-07 **A**).  
Não altera a decisão aprovada de escrita (Status APROVADO no topo deste ADR permanece).  
Introduz o gate **SC-134-R** (leitura) como **pré-requisito obrigatório** de SC-134 / **T1241**.

- Fase B = cadastro + validate + fingerprint + discovery **somente leitura**; zero PUT/PATCH/DELETE na RB5009.
- Confirmação de sessão para **leitura** é distinta da confirmação de sessão para **escrita**.
- **SC-134-R é gate mandatório antes de T1241** — sem SC-134-R verde, escrita não parte.
- **D-B-06 = B**: GETs bridge/port/vlan **diferidos** à fase de escrita (W4-C / pré-check); sem implementação desses GETs na Fase B.
- **D-B-09 = A**: credencial RO **retida** até o fim do piloto; revoke no encerramento.
- **D-B-10 = A**: após revoke OpenBao, operador remove token na RB5009 offline (SOP obrigatório); plataforma não remove via API nesta fase.
- nftables/D-7-11 permanece fora (D-B-05 **A** — só placeholders).
- Auth de sessão leitura (D-B-01 **A**) e execução READ em `lab-a` (D-B-04 **A**)
  permanecem; operações lab subsequentes cobertas pela **Autonomia de Laboratório**.

Doc mestre da fase: `specs/0045-piloto-lab-routeros-vlan/fase-b-leitura-rb5009.md`.  
Checklist: `specs/0045-piloto-lab-routeros-vlan/checklists/fase-b-leitura.md`.

---

## Emenda (2026-09-18) — Autonomia de Laboratório

**Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`), desde que o alvo
esteja declarado como laboratório (RB5009 lab, VMs lab, simuladores) e os guardas técnicos
sejam respeitados.

- D-B / D-7 que bloqueavam “aguardar PM” para **lab** cedem a esta política.
- Produção, cliente e equipamento não declarado: **fora** — pedir decisão.
- Evidências sanitizadas; sem IP/senha no git.

---

## Rastreabilidade

ADR-0036, 0032, 0020, 0034 · spec `0045-piloto-lab-routeros-vlan` · D-7-01…04, 11–12 · emenda Fase B / D-B-01…10 ✅ (PM Ricardo, 2026-09-17) · Autonomia de Laboratório 2026-09-18
