# Runbook — topologia oficial de VMs NetOps

Fonte permanente da topologia de VMs do projeto. Em conflito com menções históricas de IP
(relatórios, evidências antigas), **esta tabela prevalece**. Detalhe operacional das trilhas A/B:
[`desenvolvimento-paralelo.md`](./desenvolvimento-paralelo.md). Ambiente de isolamento por
nftables: [`ambiente-validacao-linux.md`](./ambiente-validacao-linux.md).

**Não** versionar `.env`, tokens, chaves nem certificados destas VMs.

## Inventário

| VM | IP | Função |
|---|---|---|
| `netops-integration` | `10.0.2.80` | integração, RLS, Testcontainers e coverage |
| `netops-e2e-lab` | `10.0.2.81` | Compose AWX Lab, simuladores, mTLS, Playwright/E2E e axe |
| `lab-a` | `10.0.2.82` | desenvolvimento principal |
| `lab-b` | `10.0.2.83` | segunda trilha independente |
| `netops-services` | `10.0.2.84` | demonstração/piloto persistente |
| `netops-cml-free` | `10.0.2.85` | laboratório Cisco CML |
| `netops-fortigate-lab` | `10.0.2.86` | laboratório **FortiGate-VM** (appliance FortiOS; **não** host Linux) |

Acesso típico (VMs Linux `.80`–`.85`): `ssh ubuntu@10.0.2.8x` por chave SSH.  
`netops-fortigate-lab` (`.86`): **FortiGate-VM** — gestão via console Proxmox / GUI FortiOS quando autorizado; **não** usar `ssh ubuntu@…86`. Recuperação: console do hipervisor.

## Papéis por VM

| VM | O que cabe | O que não cabe |
|---|---|---|
| `netops-integration` (`.80`) | `test:integration`, RLS, Testcontainers, `coverage:gate` completo | E2E/Playwright/axe em paralelo com carga pesada em `.81` |
| `netops-e2e-lab` (`.81`) | Compose AWX Lab, simuladores, mTLS real, Playwright/E2E, axe | Integração/coverage pesados em paralelo com `.80` |
| `lab-a` (`.82`) | desenvolvimento principal; **RouterOS atual** | tratar como lab de demo ou hardware real |
| `lab-b` (`.83`) | segunda trilha, branch/módulo distintos de `.82` | mesma branch ou mesmo módulo que `lab-a` |
| `netops-services` (`.84`) | piloto/demo persistente **só com escopo explícito** | desenvolvimento ou gates do dia a dia |
| `netops-cml-free` (`.85`) | lab Cisco CML **só com escopo explícito** | uso implícito ou “só para testar” |
| `netops-fortigate-lab` (`.86`) | lab FortiGate-VM (appliance) **só com escopo explícito**; sem SSH Linux | uso implícito; tratar como host Ubuntu; Compose/Git na appliance |

Planejamento de instalação (sem execução): [`instalacao-cml-free-planejamento.md`](./instalacao-cml-free-planejamento.md),
[`instalacao-fortigate-lab-planejamento.md`](./instalacao-fortigate-lab-planejamento.md).
Auditoria RO + planos F1/F2 (B-038):
[`../reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`](../reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md).

## Regras obrigatórias

1. **Desenvolvimento RouterOS lab** ocorre tipicamente em `lab-a` (`10.0.2.82`), com
   escrita AWX em `netops-e2e-lab` (`.81`) quando SC-134.
2. **Testes pesados não rodam simultaneamente** em `netops-integration` (`.80`) e
   `netops-e2e-lab` (`.81`). Serializar: um host de cada vez.
3. **Isolamento por VM**: cada VM mantém Git clone, `.env`, Compose, volumes, redes, bancos e
   PKI **próprios**. Não há ambiente compartilhado entre hosts.
4. **Nunca copiar** `.env`, credenciais, volumes ou certificados entre VMs. Regenerar ou
   provisionar no destino; não “levar” segredo de um host para outro.
5. **Antes de Docker, Compose, migrações, firewall ou testes pesados**, declarar qual VM lab é a
   adequada — coberta pela **Autonomia de Laboratório** (`CLAUDE.md`) quando o alvo está na
   tabela de labs.
6. **Toda tarefa** que dependa de VM deve declarar explicitamente:
   - VMs **autorizadas** (hostname + IP) — labs;
   - VMs **proibidas** nesta tarefa (produção / não declaradas).
7. **RB5009 de laboratório** — **Autorizado pela Política de Autonomia de Laboratório**, com
   guardas técnicos. Equipamento **não** declarado como lab / produção: **proibido**.
8. **`.84`**: só se marcado demo/lab. **`.85` / `.86`**: labs autorizados sob a mesma política;
   declarar na tarefa. Produção / cliente / Internet: parar e pedir decisão.

## Declaração padrão em tarefa

Antes de qualquer comando dependente de VM, o agente registra no relatório ou no chat:

```text
VMs autorizadas: <hostname> (<IP>) [, ...]  # labs sob Autonomia de Laboratório
VMs proibidas: <produção / hosts não declarados>
```

Sem essa declaração, a tarefa não avança para Docker, Compose, migração, firewall ou teste pesado.

## Relação com Autonomia de Laboratório

A topologia lista os labs. Em lab **declarado**, Docker Engine, Compose, Testcontainers,
nftables temporários, mTLS e escrita controlada (ex. SC-134) correm sob Autonomia de Laboratório
sem “aguardar PM” repetitivo — desde que os guardas de `CLAUDE.md` sejam respeitados.
Produção, prune/`down -v`, revelação de segredo e merge/push continuam fora da autonomia.
