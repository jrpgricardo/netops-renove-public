# Implementation Plan: AWX Real para Execução Governada de Mudanças

**Status**: ✅ APROVADO — W0 concluído, W1–W2 em implementação · **Data**: 2026-09-13
· **Versão**: 1.0
**Branch**: `feature/awx-real-execucao-governada`
**Spec**: `specs/0044-automacao-governada-awx-real/spec.md`
**ADRs**: 0028–0032 **Aprovados** (não reabrir) · 0033–0036 **✅ Aprovados** (PM Ricardo,
2026-09-13)
**D-6-01…12**: **✅ Aprovadas** (todas A, PM Ricardo, 2026-09-13)

> **T1018 autorizado** (PM Ricardo, 2026-09-13): Compose AWX / código de W1-AwxReal liberado.
> Firewall (D-6-08) segue exigindo autorização **nomeada** separada antes de `nftables`.
> W5/W6 do Incremento 4.1 **não** entram neste plano.

---

## Summary

Substituir o mock HTTP do Corte B por um AWX **real de laboratório**: instância dedicada,
inventário só de simuladores, dois playbooks homologados (IOS-XE VLAN e FortiOS
`firewall_policy`), launch após as guardas já implementadas, callback mTLS ponta a ponta,
pós-validação/parcial/rollback contra o job vivo, evidências e runbooks.

A aplicação web **já orquestra**. Este incremento materializa o motor e fecha o loop lab.
Não amplia vendors, não toca produção, não relaxa ADR-0010/0030.

---

## O que este incremento faz vs Corte B

| Tema | Corte B (0043) | AWX Real lab (0044) |
|------|----------------|---------------------|
| Motor | HTTP em memória / cliente injetável | Tower API v2 contra AWX pinado |
| Compose AWX | Ausente | Arquivo **separado** de lab (D-6-02 **A**) |
| Inventário | Implícito no mock | Estático, só `lab_class` |
| Alvo | Device + allowlist ADR-0020 | + recusa `alvo_nao_laboratorio` |
| Catálogo | Tabelas + IDs de template | + `content_hash` + gate de drift |
| Callback | Testado com mTLS de serviço genérico | Serviço **AWX** real + idempotência |
| Segredo | Bridge + `credential_injection` | Confirmado em runtime; AWX sem store permanente |
| UX | Executar / rollback já existem | Status real do job; sem token na UI |
| Hardware | Nenhum | Nenhum (D-6-01 **A**) |
| Inc 4.1 W5/W6 | Fora | Fora |

---

## Pacotes W0–W4-AwxReal

| Pacote | Foco | Pré-requisito | Status |
|--------|------|---------------|--------|
| **W0-AwxReal** | Spec, ADRs 0033–0036, contratos v3, matriz, tasks | — | **✅ Feito** (2026-09-13) |
| **W1-AwxReal** | Compose lab, PKI callback, registro de instância, saúde | D-6 + T1018 | **Em implementação** (T1018 autorizado, 2026-09-13) |
| **W2-AwxReal** | Playbooks homologados, inventário, hash, gate de drift | W1 | **Em implementação** |
| **W3-AwxReal** | Launch/callback reais, simuladores VLAN+FortiOS, rollback vivo | W2 | Bloqueado (aguarda W2) |
| **W4-AwxReal** | Runbooks, evidência, E2E/axe VM, coverage, convergência | W3 | Bloqueado (aguarda W3) |

Sequência: **W0 (feito)** → (aprovação PM: **concedida** 2026-09-13) → **W1–W2 (em
implementação)** → W3 → W4. Não avançar automaticamente. Sufixo **-AwxReal**. Não confundir
com W5–W8-CorteB nem W5/W6-Inc41.

---

## Technical Context

- **Language**: TypeScript (web), Python (worker inalterado), Ansible (playbooks de lab).
- **Motor**: AWX (versão pinada — D-6-12). Cliente já em `lib/automacao/awx-client.ts`.
- **Storage**: PostgreSQL (extensões 0044); OpenBao (token AWX + credencial de simulador).
- **Testing**: Vitest unidade/contrato no Mac; integração/E2E Compose **só na VM** após
  confirmação; `apps/worker/gates.sh` sem módulo AWX.
- **Platform**: VM Linux para Compose/mTLS/nftables de lab; Mac para lint/tipos/unidade.
- **Constraints**: fail-closed; sem segredo no git; deny-by-default; RLS par org+ambiente.
- **Scale**: um AWX por instalação de lab; dois playbooks; simuladores, não frota.

Módulos existentes a **estender** (não reescrever):

```
apps/web/lib/automacao/execute.ts
apps/web/lib/automacao/awx-launch.ts
apps/web/lib/automacao/awx-client.ts
apps/web/lib/automacao/awx-secret-bridge.ts
apps/web/lib/automacao/precheck.ts
apps/web/lib/automacao/executions.ts
apps/web/app/api/internal/automacao/awx/callback/route.ts
apps/web/components/automacao/planos-ui.tsx
```

Módulos **novos** (após T1018): alinhamento/drift, saúde AWX, binding de inventário lab,
simulador IOS-XE VLAN, Compose `docker-compose.awx-lab.yml`.

Worker: **zero** arquivos novos de AWX. Gate `test_no_automation_awx.py` permanece.

---

## Constitution Check

| Princípio | Como este plano obedece |
|-----------|-------------------------|
| I Segredos | OpenBao SoT; sem store AWX; sem valor em artefato (ADR-0035) |
| II Tenancy | RLS nas tabelas novas; callback ignora `org_id` |
| III Auditoria | Fail-closed no launch real, drift, deny de lab |
| IV Multivendor | Dois playbooks tipados; sem CLI livre |
| V Humano no circuito | Guardas do Corte B intactas; IA não lança |
| VI Observabilidade | Correlação + saúde + evidência sanitizada |
| VII UX NOC | Status real; parcial visível; sem token na tela |

Violação sem ADR aprovado bloqueia integração. ADRs 0033–0036 estão **✅ aprovados**
(PM Ricardo, 2026-09-13).

---

## Gates (T1018 autorizado — W1–W2 em implementação)

Durante W1–W3: só a fatia alterada (unidade/contrato locais).

Antes de commit/merge (W4): `coverage:gate` completo, E2E/axe, worker gates, validações
VM **aplicáveis** (Compose AWX lab + simuladores). Não rodar `test:integration` completo
à parte se o `coverage:gate` completo já passou no mesmo fechamento.

VM: escrever *Ação necessária: ligue a VM Linux e confirme quando estiver pronta* e
esperar confirmação. Sem equivalência no Mac.

Piso: 90% `lib/automacao` e módulos novos de alinhamento/saúde; 70% global.

---

## Infraestrutura prevista (T1018 autorizado; execução em VM segue exigindo confirmação)

1. `deploy/compose/docker-compose.awx-lab.yml` — AWX pinado (`netops/awx-lab-api:0.1.0`,
   ADR-0033), project, execution env.
2. Simulador IOS-XE VLAN + extensão FortiOS policy.
3. Allowlist temporária de lab (D-6-08 aprovada **A**) — aplicação em `nftables` ainda
   **só com autorização nomeada** separada.
4. Emissão de cert de serviço AWX via PKI existente (`deploy/compose/pki/issue.sh`).
5. Seed de catálogo/limites **sem** IPs literais nos arquivos versionados.

---

## UX

- Reusar `planos-ui.tsx`: executar / cancelar / rollback humano.
- Superfície nova mínima: indicador de alinhamento/saúde (sem URL com token).
- `sucesso_parcial` permanece explícito (já corrigido contraste WCAG no Corte B).
- Sem campo de credencial AWX na UI.

---

## Riscos

| Risco | Mitigação |
|-------|-----------|
| Playbook ecoa `credential_injection` | Contrato de playbook + varredura T936 estendida |
| Drift silencioso | Gate FR-115 obrigatório antes do launch |
| Compose AWX acoplado à produção | ADR-0033 / D-6-02 **A** |
| Firewall de produção reusado | D-6-08 **A**; parada até autorização nomeada |
| Confundir com W5-Inc41 | Nomenclatura -AwxReal; B-017 fora |
| Fidelidade do simulador | Critérios de piloto; hardware = B-029 |

---

## Project Structure (documentação)

```text
specs/0044-automacao-governada-awx-real/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── tasks.md
├── contracts/
│   ├── api-automacao-governada-v3.yaml
│   └── permission-matrix.md
└── checklists/
    ├── requirements.md
    └── quality.md
docs/adr/0033-awx-dedicado-laboratorio.md
docs/adr/0034-inventario-job-templates-controlados.md
docs/adr/0035-token-servico-awx-openbao.md
docs/adr/0036-simuladores-antes-de-hardware.md
```
