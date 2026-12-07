# Relatório W0 — AWX Real para Execução Governada (planejamento)

**Data**: 2026-09-13 · **Branch**: `feature/awx-real-execucao-governada` (a partir de `main`)
**Incremento**: 6 / `specs/0044-automacao-governada-awx-real/`
**Autor do planejamento**: agente · **Aprovação**: pendente (Ricardo / PM)

---

## Tarefas concluídas (só planejamento)

- Branch criada de `main` (não há commit).
- Spec, plan, research, data-model, quickstart, tasks T1000–T1069.
- Contrato OpenAPI v3 + matriz sem células `?`.
- Checklists de requisitos e qualidade.
- ADRs 0033–0036 **propostos** (não aprovados).
- Backlog: Corte B marcado implementado (mock); B-029 (hardware) aberto; D-6 em espera.
- Subagentes: arquitetura AWX, segurança/RBAC, operação/UX/testes.

## Não feito (de propósito)

- Código, Compose AWX, firewall, PKI emitida, credenciais, simulador novo.
- Equipamento real, merge, push, commit.
- W5/W6 do Incremento 4.1.

## Gates

Nenhum gate de código. Não aplicável a W0.

## Cobertura

Não alterada.

## Decisões dentro da autonomia

- Número do incremento: **0044** (seguinte a 0043).
- Pacotes: **W0–W4-AwxReal**.
- Quatro ADRs em vez de reabrir 0029–0032.
- Códigos novos: `awx_drift`, `alvo_nao_laboratorio`, `fora_do_piloto`.

## Divergências / pendências

- D-6-01…12 e T1015–T1018 aguardam o PM.
- Pin concreto da imagem AWX só após D-6-12.
- T1028 (firewall lab) só com autorização nomeada.

## Sugestão de commit (quando o PM pedir)

```
docs(inc6): planejar AWX real de laboratório (0044, ADRs 0033–0036)
```

Não incluir `.env`, certificados, caches nem `docs/apresentacao/`.

---

## Aprovação PM 2026-09-13

**Aprovado por**: Ricardo (PM) · **Data**: 2026-09-13

- **D-6-01 … D-6-12**: todas as doze decisões aprovadas como **A** — sem alteração ao
  proposto no `spec.md`. Ver tabela atualizada em
  `specs/0044-automacao-governada-awx-real/spec.md` (seção "Decisões PM").
- **ADRs 0033–0036**: status alterado para **✅ APROVADO — PM Ricardo, 2026-09-13** em cada
  arquivo (`docs/adr/0033`…`0036`), com as decisões D-6 vinculadas marcadas como aprovadas.
- **Pin de imagem AWX (D-6-12 A)**: documentado no ADR-0033 como
  `netops/awx-lab-api:0.1.0` — controlador de laboratório com subset da API Tower v2,
  buildado a partir deste repositório. **Não é `latest`**. O Compose de laboratório
  separado (D-6-02 A, `deploy/compose/docker-compose.awx-lab.yml`) usa exclusivamente esse
  pin. AWX Operator e AAP comercial permanecem **fora deste corte**.
- **T1018**: autorizado. Pacote **W1-AwxReal** (Compose lab, PKI de callback, registro de
  instância, saúde) e **W2-AwxReal** (catálogo, inventário, gate de drift) liberados para
  implementação.
- **Ressalva mantida (D-6-08)**: a política de allowlist temporária de lab está aprovada
  como decisão, mas a aplicação concreta em `nftables` (T1028) continua exigindo
  autorização **nomeada** separada, conforme `CLAUDE.md` — gate bloqueado não é
  autorização.

### Artefatos atualizados nesta aprovação (documentação, sem código de aplicação)

- `docs/adr/0033-awx-dedicado-laboratorio.md`
- `docs/adr/0034-inventario-job-templates-controlados.md`
- `docs/adr/0035-token-servico-awx-openbao.md`
- `docs/adr/0036-simuladores-antes-de-hardware.md`
- `specs/0044-automacao-governada-awx-real/spec.md`
- `specs/0044-automacao-governada-awx-real/plan.md`
- `specs/0044-automacao-governada-awx-real/tasks.md`
- `specs/0044-automacao-governada-awx-real/checklists/requirements.md`
- `specs/0044-automacao-governada-awx-real/checklists/quality.md`
- `docs/backlog.md`
- Este relatório

### Próximo passo

Iniciar **W1-AwxReal** (Compose lab, PKI, registro de instância, saúde) conforme
`plan.md` e `tasks.md`. Gates de código, Compose e VM seguem `CLAUDE.md` — Compose/mTLS
reais só na VM Linux, após confirmação explícita do usuário.
