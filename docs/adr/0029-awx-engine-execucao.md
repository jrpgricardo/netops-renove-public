# ADR-0029 — AWX como engine de execução da automação governada

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-11
**Data de proposta**: 2026-09-11 · **Data de aprovação**: 2026-09-11
**Escopo**: Incremento 5 / Corte B
**Origem**: spec `0043-automacao-governada-corte-b`; Constitution Princípio V (Humano no Circuito);
ADR-0028 (pipeline interno até `aprovado`, sem execução)

---

## Contexto

O Corte A (ADR-0028) entrega governança até o estado `aprovado` e **proíbe** escrita em equipamento.
O PRD §5 exige catálogo de playbooks AWX, execução de escrita com aprovação, pré/pós-checagens,
interrupção segura e rollback declarado.

O Corte B precisa de um motor de execução. Três abordagens foram consideradas:

**Opção A — AWX como engine externo de job templates**:
- Playbooks tipados no catálogo NetOps mapeiam 1:1 para job templates AWX.
- A aplicação web dispara o job **depois** de RBAC, RLS, janela, allowlist e auditoria fail-closed.
- AWX não decide autorização de produto; só executa o template já autorizado.

**Opção B — Escrita Nornir/NAPALM no worker**:
- Worker passa a aplicar config.
- Colide com ADR-0010 (worker sem PG/OpenBao) e mistura coleta com mudança.

**Opção C — Motor ad hoc (SSH direto da web / Rundeck / scripts)**:
- Nova superfície sem catálogo tipado; duplica o que o PRD já nomeia como AWX.

---

## Decisão

Adotar **Opção A — AWX como único engine de escrita** no Corte B, condicionado a D-5-B-09
(topologia/callback) e D-5-B-10 (credencial no launch).

Regras:

1. Nenhuma rota NetOps envia CLI livre ao dispositivo.
2. Job template fora do catálogo `automation_playbook` é recusado (`playbook_nao_catalogado`).
3. LLM mock (ADR-0024) **não** chama AWX; só o plano `aprovado` + playbook catalogado disparam.
4. Indisponibilidade do AWX falha fechada: plano permanece `aprovado`; zero escrita.
5. Esta ADR **não** autoriza o worker a falar com PostgreSQL, OpenBao ou AWX (ver ADR-0030).

---

## Decisões PM vinculadas (aprovadas 2026-09-11)

| ID | Tema | Decisão |
|----|------|---------|
| D-5-B-09 | Topologia AWX e autenticação do callback | **A** — AWX dedicado; callback mTLS + claim |
| D-5-B-10 | Credencial no disparo | **A** — OpenBao SoT + secret-bridge no launch |
| D-5-B-05 | Quem publica o catálogo | **A** — só `admin_plataforma` |
| D-5-B-06 | Fornecedores/classes cobertos | Piloto: `cisco_ios_xe`/`vlan`, `fortios`/`firewall_policy` |

Compose/AWX **ainda não** entra no repositório até autorização explícita de implementação (W6-CorteB).

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — AWX (**proposta**) | Alinha PRD §5; catálogo auditável; humano no circuito | Nova dependência de infraestrutura |
| B — Nornir no worker | Reusa Incremento 2 | Quebra ADR-0010; mistura leitura e escrita |
| C — SSH/Rundeck ad hoc | Aparente simplicidade | Sem tipagem, sem catálogo, nova superfície |

---

## Consequências (se aprovado)

- Dependência nomeada de AWX na instalação do piloto (parada Constitution: infra nova).
- Contratos v2: `POST .../executar`, callback interno, status de job.
- Catálogo `automation_playbook` com risco e `rollback_declared`.
- ADR-0028 permanece válido para o pipeline pré-execução.
- Rollback e allowlist de escrita ficam em ADR-0031 e ADR-0032.

---

## Rastreabilidade

- Spec `0043-automacao-governada-corte-b/spec.md` (v0.1)
- Plan / contratos v2 / permission-matrix do mesmo incremento
- ADR-0028 (pipeline Corte A — módulo interno)
- ADR-0010 (worker isolado)
- ADR-0008 (trilha como teto de disponibilidade)
- Constitution Princípios I, III, IV, V
- PRD §5, §9
