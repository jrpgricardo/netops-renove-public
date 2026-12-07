# Quickstart / Plano de piloto — RouterOS VLAN lab

**Status**: Planejamento · **Data**: 2026-09-17  
**D-7-* / ADRs 0037–0038**: ✅ aprovados.  
**W4-A (T1240)**: ✅ simulador. **W4-B**: planejamento leitura (`fase-b-leitura-rb5009.md`).  
**W4-C**: escrita bloqueada até SC-134-R + auth escrita.

**Não executar** escrita AWX, firewall apply, ou I/O na RB5009 até waves explícitas +
confirmações nomeadas (leitura ≠ escrita; nftables = D-7-11).

---

## Objetivo do piloto

Provar **uma** classe de escrita: criar e remover VLAN de teste via **bridge VLAN
filtering** em RouterOS lab (RB5009), sob Automação governada + AWX Lab, com evidência
sanitizada — **depois** de provar o alvo em **somente leitura** (Fase B / SC-134-R).

**Meta escrita (D-7-04)**: **3 execuções de ida + 1 rollback** verdes no hardware.  
**SC-134-R não conta** nessa meta.

---

## Fases do piloto

### Fase P0 — Ambiente (operacional; pós-W1–W3)

1. Branch/código pós-W1–W3 implantado no host de lab.
2. Migrações incluindo `lab_routeros_vlan` aplicadas.
3. AWX lab saudável; playbooks bridge-vlan homologados; hashes alinhados (necessário p/ P2).
4. Operador(es) com RBAC; mesmo ator só se plano `sod_policy=lab_rbac` (ADR-0039 C) — p/ escrita.
5. Device `routeros` validado; destino autorizado; backup evidence recente — ver P1.5/P2a.
6. Limite `(routeros, vlan)` `allowed=true` — p/ escrita.
7. Binding `lab_class=lab_routeros_vlan`, `inventory_name` lógico — p/ escrita.
8. UI: seletor de playbooks homologados (D-7-08) — sem UUID manual.
9. Credencial: aliases no OpenBao (D-7-06 / D-B-02) — sem colar em chat/git.

### Fase P1 — Simulador (opcional — D-7-03 B)

1. Intenção → plano → approve → execute → pós-check → rollback.
2. Contar idas/rollbacks; **não** bloqueia SC-134; T1240 ✅.

### Fase P1.5 / P2a — Leitura RB5009 (SC-134-R) — **antes** da escrita

Doc: `fase-b-leitura-rb5009.md` · Checklist: `checklists/fase-b-leitura.md`.

**Parar e obter confirmação explícita de sessão para LEITURA** (D-B-01 **A**) — distinta da
confirmação de escrita.

1. PM responde D-B-01…10 (T1248) — ✅ 2026-09-17; T1249 aprova artefatos para I/O de leitura.
2. Declarar VM autorizada = `lab-a` (D-B-04 **A**); **não** usar demais VMs NetOps
   nesta wave de leitura.
3. Cadastrar device lab + credencial **RO** no OpenBao (T1250) — sem valor em chat/git.
4. `device.validate` HTTPS REST + discovery GET `/rest/system/resource` (modelo, versão,
   serial, uptime) + `host_identity.confirm` (T1251).
5. Listar placeholders allowlist (D-B-05 **A**) — **não** apply nftables.
6. Evidência sanitizada SC-134-R (T1252) — sem IP/senha REST.
7. **Reter** credencial RO até o fim do piloto (D-B-09 **A**); no encerramento: revoke
   OpenBao + SOP limpeza offline do usuário REST RO no box (D-B-10 **A**) — plataforma **não** remove via API.
8. Abortar se qualquer regra A1–A8 de `fase-b-leitura-rb5009.md` disparar.

**Abortos específicos da fase de leitura**

- Dúvida de produção; fingerprint divergente/recusado; credencial não-RO / grupo com write.
- Pedido de apply firewall ou de escrita AWX/T1241 nesta fase.
- Risco de vazar segredo/IP; auth de sessão ausente ou só de escrita; VM inadequada.

### Fase P2 — Hardware RB5009 lab — **escrita** (evidência principal SC-134)

**Parar e obter confirmação explícita** do PM/operador para **ESCRITA** (≠ leitura).  
Pré-requisito: SC-134-R verde.

1. Confirmar faixa VLAN **3000–3010** (D-7-10) livre na box + confirmação no plano.
2. **Baseline lab obrigatório (T1285):** `bridge-lab` existente com `ether2` como porta
   tagged — validação **RO** antes de `POST` sessão escrita; se ausente → **aborto 409**
   (`lab_baseline_ausente` / códigos bridge/porta); a plataforma **não** cria bridge/porta.
3. Pré-check web+playbook verdes (bridge, tagged/untagged, conflito, host identity).
4. Mesma jornada: intenção → plano (`sod_policy`) → aprovação → execute → pós-check.
5. Completar **3 idas** verdes; **1 rollback** humano catalogado (D-7-07).
6. Evidência: IDs de plano/execução, status, códigos — **sem** senha REST, sem dump REST
   autenticado, sem IP em repositório.

### Fase P3 — Fechamento

1. Comparar contagens a D-7-04 (3+1) — só escrita.
2. Registrar divergências no backlog.
3. Decisão de convergência do incremento.

---

## Critérios de abortar ensaio (geral + escrita)

Lista canônica **P2-1…P2-10** (D-C-08 **A**). Checklist operacional:
`docs/runbooks/sc134-abortos-p2-checklist.md` · mesa: `docs/runbooks/checklist-sessao-sc-134.md` §5.

| # | Condição |
|---|----------|
| P2-1 | Dúvida de que o alvo é **produção** |
| P2-2 | Fingerprint divergente / identidade recusada |
| P2-3 | Pré-check vermelho / `vlan_id` fora de 3000–3010 / conflito |
| P2-4 | AWX drift / motor indisponível / hash ≠ catálogo |
| P2-5 | Operação fora do modelo bridge/VLAN lab homologado |
| P2-6 | Pedido de alterar nftables/allowlist sem autorização nomeada (D-7-11 / D-C-02) |
| P2-7 | Escrita sem SC-134-R verde ou sem auth de sessão **escrita** (D-C-01 **A**) |
| P2-8 | Risco de versionar segredo, IP de bancada, dump REST ou Basic Auth |
| P2-9 | Janela UTC expirada **ou** backup/operador(es) incompletos (D-C-07) **ou** execute sem `automation.plan.execute` |
| P2-10 | Backup offline **não** evidenciado |

Qualquer disparo → parar launches, trap allowlist se houve apply, evidência `aborted`.

---

## Contatos / papéis no ensaio

Modelo placeholders / ADR-0039: `docs/runbooks/sc134-papeis-nomes-TEMPLATE.md`.  
Auth datada: `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md`.

| Papel (auditoria) | Responsabilidade |
|-------------------|------------------|
| Criador | `automation.plan.create` — server seta `sod_policy` |
| Aprovador | `automation.plan.approve` — = criador só se `lab_rbac` |
| Executor | `automation.plan.execute` — = criador só se `lab_rbac` |
| Admin plataforma | Catálogo, binding, limites, cofre |
| Operador inventário | Cadastro / validate / confirm (Fase B) |
| PM | Autoriza leitura/escrita/nftables; fecha SC / B-037 |

---

## Fora do piloto (até auth nomeada)

nftables apply, novas classes RouterOS, LLM no caminho de escrita, WIP demo nesta branch,
commit de evidência com segredo, PUT/DELETE na RB5009 durante Fase B.
