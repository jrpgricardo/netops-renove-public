# Implementation Plan: Automação Governada por IA — Corte B (Incremento 5)

**Status**: Planejamento aprovado · **Data**: 2026-09-11 · **Versão**: 1.0  
**Spec**: `specs/0043-automacao-governada-corte-b/spec.md`  
**ADRs**: 0029–0032 (**Aprovados** — PM Ricardo, 2026-09-11)  
**D-5-B-01…10**: **Aprovadas**

> W5–W8-CorteB: **concluídos** (mock HTTP AWX; sem Compose AWX real).  
> Commit W8: `86d6f6d`. Compose AWX real / Inc 4.1 W5–W6: fora de escopo até nova autorização PM.

---

## Summary

O Corte B executa o que o Corte A só aprovou: **AWX** como motor, catálogo tipado, janelas,
pré/pós-validação, rollback conforme playbook, auditoria fail-closed e limites por fornecedor
no piloto (`cisco_ios_xe`/`vlan`, `fortios`/`firewall_policy`).

Pacotes **W5–W8-CorteB** (Incremento 5). **Não confundir** com W5/W6 do Incremento 4.1 (B-017) —
esses permanecem **bloqueados** (T781 + nova autorização).

---

## O que Corte B faz vs Corte A

| Tema | Corte A (0042) | Corte B (0043) |
|------|----------------|----------------|
| Plano | Intenção → preview → aprovação | Consome plano `aprovado`; não regenera `plan_structured` |
| AWX | Proibido | Motor exclusivo de escrita (ADR-0029) |
| Equipamento | Zero escrita | Escrita só via playbook catalogado + allowlist + limite piloto |
| Aprovação de plano | Quatro olhos (D-5-02/04) | Inalterada; **execução** com D-5-B-01/02 |
| Quem executa | N/A | Só `gestor`/`admin_plataforma`; ≠ solicitante |
| Janela | Não | Obrigatória; fora → 409; exceção rollback automático pós-falha |
| Pré/pós | Conflitos do plano | Playbook + allowlist + backup + evidência |
| Rollback | Inaplicável | Política no playbook (D-5-B-04 **C**) |
| Worker | Sem PG/OpenBao | Mantido (ADR-0030); não é motor de escrita |
| LLM / tickets | Mock / fora | Mock / fora |
| Auditoria | Fail-closed no plano | Fail-closed no disparo, callback, cancel, rollback |

---

## Pacotes W5–W8-CorteB

| Pacote | Foco | Pré-requisito | Status |
|--------|------|---------------|--------|
| W0 | D-5-B + ADRs 0029–0032 + matriz sem `?` | — | **FEITO** (2026-09-11) |
| **W5-CorteB** | Modelo: catálogo, execução, janela, limites; contratos v2; sync RBAC | Autorização PM de código | **FEITO** |
| **W6-CorteB** | Integração AWX + fronteira worker + secret-bridge (mock HTTP) | W5-CorteB; ADR-0029/0030/0032 | **FEITO** (mock; sem Compose) |
| **W7-CorteB** | Executar/cancelar, janelas, pré/pós, UI execução; B-027 omitir intent para leitor | W5–W6-CorteB | **FEITO** |
| **W8-CorteB** | Rollback, limites piloto, gates locais + **VM Linux** | W7-CorteB | **FEITO** (100% gates locais e VM) |

Sequência: W0 → W5 → W6 → W7 → W8 (sufixo **-CorteB**). Não avançar automaticamente.

---

## Technical Context (congelado pelas decisões)

- **Execução**: `admin_plataforma` \| `gestor`; `executed_by` ≠ `plan.created_by`.
- **Catálogo**: publish só `admin_plataforma`.
- **Janela**: 409 fora; exceção rollback automático pós-falha.
- **Timeout / retenção**: 30 min / 90 dias.
- **AWX**: dedicado; callback mTLS + claim.
- **Segredo**: OpenBao + secret-bridge no launch apenas.
- **Piloto write limits**: só as duas linhas vendor/classe acima.
- **Gates VM**: Compose/mTLS/AWX — *ligar VM e confirmar* antes de rodar.

---

## Constitution Check

Inalterado em espírito: I–VII conforme plan v0.1; D-5-B-10 **A** preserva Constitution I.

---

## Gates (quando houver código autorizado)

Locais + worker + VM conforme checklist `quality.md`. Piso 90% `lib/automacao` antes do coverage gate.

---

## Riscos residuais

- AWX superfície nova — mitigado por ADRs aprovados + deny-by-default piloto estreito.
- Confusão W5-Inc41 vs W5-CorteB — prefixo obrigatório em tasks/comms.
- B-028 E2E e B-027 intent: pacote UX, não bloqueiam W0.

---

## Rastreabilidade

Spec 0043 v1.0, contratos v2, matriz sem `?`, ADRs 0028–0032, PRD §5/§9, Constitution I/III/V.
