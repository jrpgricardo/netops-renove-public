# F1 — readiness comum CML / FortiGate (B-038)

**Tipo**: planejamento documental · **Sem I/O** · **Sem migração de schema**  
**Branch**: `feature/f1-cml-forti-specs` (formalização 0046/0047)  
**Base main (referência)**: `main@4bc762b` · encerramento piloto RouterOS (`0045` / B-037 plataforma)  
**Data**: 2026-09-20

Pacote **transversal** aos incrementos (**especificação formal** — não stub):

| Incremento | Alvo | Gate leitura | Nota |
|------------|------|--------------|------|
| [`0046-lab-cml-iosxe-leitura`](../0046-lab-cml-iosxe-leitura/) | Controller CML `.85` + nó IOS-XE | **SC-CML-R** | Controller ≠ nó ≠ Forti |
| [`0047-lab-fortios-leitura`](../0047-lab-fortios-leitura/) | Appliance FortiGate-VM `.86` | **SC-FTG-R** | Sem SSH Ubuntu / OpenBao na caixa |

**Paralelismo**: código 0046 ∥ 0047 OK · **I/O autenticado serializado** · **F2 write fora** · **B-037-E3** **PENDING_OFFLINE** (2026-09-21).  
**Sessão RO**: bloqueada até alias (evidências `PENDING_AUTH`).

## Artefatos deste diretório

| Arquivo | Conteúdo |
|---------|----------|
| [`gates-sc-cml-r-sc-ftg-r.md`](./gates-sc-cml-r-sc-ftg-r.md) | Definição de gates vs SC-134 / SC-134-R / SC-119 |
| [`operational-states.md`](./operational-states.md) | Vocabulário único de estados F1 |
| [`evidence-model-sanitized.md`](./evidence-model-sanitized.md) | Modelo de evidência sanitizada CML e Forti |

## Checklist operacional único

Preflight executável (humano/agente):  
[`docs/runbooks/f1-readiness-checklist-cml-forti.md`](../../docs/runbooks/f1-readiness-checklist-cml-forti.md)

## Decisões (rastreio — não inventar sessão RO)

| ID | Assunto | Estado |
|----|---------|--------|
| D-CML-01 | Abrir incremento 0046 formalmente | **Elevado** — spec formal W0 2026-09-20 |
| D-CML-02 | Auth sessão leitura CML datada | **Pendente** — bloqueia I/O (+ alias) |
| D-F-01 | Abrir incremento 0047 formalmente | **Elevado** — spec formal W0 2026-09-20 |
| D-F-02 | Auth sessão leitura Forti datada | **Pendente** — bloqueia I/O (+ alias) |
| D-F-07 | Ratificar IDs **SC-CML-R** / **SC-FTG-R** | Definidos aqui; ratificação PM se exigida no formulário F1 |

**D-F-07**: IDs e critérios estão **definidos neste pacote**; ratificação PM permanece checklist em aberto até texto datado no formulário F1, se exigido.

## Referências

- `docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md`
- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`
- `docs/backlog.md` — **B-038**
