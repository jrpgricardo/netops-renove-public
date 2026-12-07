# Specification Quality Checklist: Copiloto IA de Consulta e Diagnóstico

**Purpose**: Validar completude da spec antes de aprovação formal e implementação
**Created**: 2026-09-02
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] Focado em valor operacional NOC/SRE (investigação sem mutação)
- [x] Escrito para stakeholders — limites explícitos vs PRD completo
- [x] Idioma pt-BR declarado como requisito
- [x] Seções obrigatórias completas (user stories, FR, SR, SC, limites)

## Requirement Completeness

- [x] Sem marcadores [NEEDS CLARIFICATION] pendentes
- [x] Requisitos testáveis (envelope, RBAC, redação, fail-closed)
- [x] Critérios de sucesso mensuráveis (SC-001–SC-005)
- [x] Cenários de aceite por user story
- [x] Dependências Inc 1–3A documentadas
- [x] Escopo delimitado — sem execução, sem equipamento real

## Feature Readiness

- [x] FR mapeiam para domínios existentes (device, alert, connector, sync)
- [x] Distinção fato/inferência/indisponível exigida
- [x] correlation_id e evidências obrigatórios
- [x] Segurança alinhada à Constitution (sem segredo ao LLM)

## Decisões PM (aprovadas 2026-09-02)

- [x] Política de retenção de conversas — **90 dias fixos no MVP**; descarte automatizado auditado (`copilot.retention.purge`); configurável por org — incremento futuro
- [x] Leitor com `copilot.query` — **aprovado**; matriz concede `copilot.query` e `copilot.conversation.read`; retrievers limitados ao RBAC de domínio
- [x] Provedor LLM e DPA — adaptador **OpenAI-compatible** stub preparado; **mock no CI**; sem credencial real nem dados reais até DPA/contrato aprovado
- [x] Limiar `stale_data` — **> 24 h**: `staleWarning` + inferência cautelosa; **> 7 dias**: `unavailable[]` / `stale_data`; configurável por org — incremento futuro

## Notes

Planejamento gerado pós-merge `v3a-reconciliacao-nautobot`. ADRs **0023–0026** em **Proposta** — exigem
aceite formal antes de implementação (Constitution). Decisões PM consolidadas em **2026-09-02** (ver
`spec.md` §Decisões PM). Consolidado após revisão dos subagentes de produto, arquitetura, segurança,
UX, dados e testes.

**keep_separate** e resoluções 3B permanecem fora — Copiloto só lê estado materializado.
