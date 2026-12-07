# Quality Gate Checklist: Cadastro e Validação de Dispositivos

**Purpose**: Auditar qualidade dos requisitos e decisões de desenho antes de `/speckit-implement`
**Created**: 2026-08-26 · **Atualizado**: 2026-08-31
**Feature**: [spec.md](../spec.md) · **Plano**: [plan.md](../plan.md)

**Estado**: spec **Aprovada**; plano, ADRs 0019–0021 e artefatos de desenho gerados 2026-08-31.

---

## Conflitos resolvidos

- [x] CHK001 Rotação invalida veredito — FR-009 + ADR-0019
- [x] CHK002 SC-004 mensurável — piloto real; simuladores excluídos

---

## A. Qualidade dos Requisitos

### A1. Cadastro e escopo

- [x] CHK003 Catálogo **global versionado**; UI não revela uso entre orgs — FR-002, research D1
- [x] CHK004 Unidade operacional arquivada — device permanece; filtro na listagem; sem cascade — data-model
- [x] CHK005 FR-005 verificável — teste contrato ausência rotas sync/import — T423
- [x] CHK006 Device arquivado — excluído de buscas ativas; histórico preservado — FR-006, data-model

### A2. Credenciais e versionamento

- [x] CHK007 Credencial compartilhada permitida; impacto antes de rotacionar — FR-009, T422
- [x] CHK008 Revogação durante validação — veredito auth_failure ou interrupted — edge case + T438
- [x] CHK009 Invalidação inclui vereditos de falha — FR-009 revisado 2026-08-31

### A3. Validação e falhas

- [x] CHK010 Onze categorias + precedência ADR-0021 — mutuamente exclusivas por ordem
- [x] CHK011 TLS vs host_identity_untrusted — ADR-0021 distingue
- [x] CHK012 Recuperação órfã 2× timeout — spec edge case, research D12, T438
- [x] CHK013 Worker indisponível — veredito plataforma distinto; 503 Redis — T430
- [x] CHK014 Rate limit por dispositivo; curva FR-005 — research D11
- [x] CHK015 Notificação pós-tela — fora MVP; listagem refresh; backlog opcional
- [x] CHK016 Fixação IP — duração do job; retentativa nova resolução — research D2

### A4. Descoberta

- [x] CHK017 Falha parcial vs limitação plataforma — FR-022 + flag `partial`
- [x] CHK018 Revalidação limpa divergência pendente obsoleta — T443
- [x] CHK019 raw_output.read justificado SR-004 — rbac-matrix-2

### A5. Critérios de aceite

- [x] CHK020 SC-002 denominador/janela — research D10
- [x] CHK021 SC-004 Renove antes piloto — Pré-requisitos; não merge
- [x] CHK022 UX estados distintos — ADR-0021, T421, T444
- [x] CHK023 SC-005/006 — mutação + matriz cenários T433
- [x] CHK024 Rastreabilidade — tasks ↔ FR mapeados em tasks.md

## C. Coerência Incremento 1

- [x] CHK025 Dependências 1A.1+1A.2+1B — spec Dependência revisada
- [x] CHK026 De-para — tabela spec mantida
- [x] CHK027 allowlist-extension + ADR-0020 cobre FR-018
- [x] CHK028 probe-v1 substituído por probe-v3; R8/R9/R11 → ADR-0021/research

## D. Decisões de desenho (novo — 2026-08-31)

- [x] CHK029 ADR-0019 secret bridge dispositivo
- [x] CHK030 ADR-0020 três camadas allowlist
- [x] CHK031 ADR-0006 Redis ativado
- [x] CHK032 Faseamento A/B fabricantes — research D1
- [x] CHK033 B-005 fora escopo confirmado
- [x] CHK034 Revalidação automática fora escopo confirmado

## Notes

- CHK015 (notificação async) registrado como melhoria futura — não bloqueia implementação.
- Implementação inicia após aprovação explícita do responsável pelo produto para `/speckit-implement`.
