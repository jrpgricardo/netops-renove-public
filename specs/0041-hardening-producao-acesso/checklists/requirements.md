# Specification Quality Checklist: Hardening de Produção e Acesso (Incremento 4.1)

**Purpose**: Validar completude e qualidade da spec antes de planejamento detalhado de execução e implementação  
**Created**: 2026-09-05  
**Feature**: [spec.md](../spec.md)  
**Contratos**: [security-requirements.md](../contracts/security-requirements.md), [product-api-v1-41-auth.yaml](../contracts/product-api-v1-41-auth.yaml)

## Content Quality

- [x] Sem detalhes de implementação como requisito (linguagens, frameworks) — comportamento e gates apenas
- [x] Focado em valor operacional (promoção segura, acesso previsível, recoverability)
- [x] Escrito para stakeholders (Operador de Plataforma, PM, segurança de host)
- [x] Seções obrigatórias completas (user stories, FR, SR, SC, fora de escopo)
- [x] Idioma pt-BR

## Requirement Completeness

- [x] Sem marcadores [NEEDS CLARIFICATION] pendentes nas decisões D1–D7
- [x] Requisitos testáveis e inequívocos (1/N/0 pares; 303 vs 204; erro_interno; drill; data0)
- [x] Critérios de sucesso mensuráveis (SC-001–SC-006)
- [x] Critérios de sucesso agnósticos de stack (comportamento observável)
- [x] Cenários de aceite por user story
- [x] Casos de borda identificados (drill falho; restore falho; zero pares; W6 mesmo dia)
- [x] Escopo delimitado — sem LLM real, AWX, automação de rede, mudanças em equipamento
- [x] Dependências e pré-requisitos identificados (Inc 1–4; VM só sob autorização de execução)

## Feature Readiness

- [x] FR mapeiam backlog B-004, B-005, B-017, B-019 e P0 login/sessão
- [x] SR-041-* e nota de revisão SR-010 (D2) publicados em contracts/
- [x] Delta OpenAPI login/scope publicado antes do código
- [x] W5/W6 explicitamente **não** pré-autorizados (D7)
- [x] Planejamento apenas — sem implementação neste marco

## Decisões PM (aprovadas 2026-09-05)

- [x] **D1** — Navegador: `303 See Other` + `Location`; API: `204` sem corpo; **proibido** `204+Location` como redirect de browser
- [x] **D2** — Zero pares: sessão válida + estado explícito **sem escopo**; sem nomes/contagens/existência de outras orgs; **não** 401 credencial-like
- [x] **D3** — Pós-recreate PG: restaurar dump validado no volume novo; **nunca** volume vazio para instalação persistente
- [x] **D4** — Drill B-004 mensal em clone efêmero isolado (VM Linux); evidência sanitizada assinada pelo Operador de Plataforma
- [x] **D5** — B-019 via **adendo** à ADR-0018 (outro agente escreve o ADR; este checklist só rastreia a decisão)
- [x] **D6** — Materialização dos artefatos em `specs/0041-hardening-producao-acesso/` (+ ADR-0027 conforme spec)
- [x] **D7** — W5/W6 **não** pré-autorizados; confirmação explícita na execução; W5 só após W4 do ciclo + T0 retido; W6 **não** no mesmo dia civil que W5

## Notes

Revisão de qualidade em **2026-09-05** alinhada a `spec.md` (status: planejamento aprovado).

Contratos deste pacote cobrem segurança (SR-041, P0, B-004/B-005/B-017/B-019, nota SR-010) e o delta OpenAPI de auth. A matriz RBAC não muda células neste incremento — apenas endurece respostas e destinos pós-login.

Itens de execução destrutiva (W5 recreate/restore, W6 firewall data0) permanecem **bloqueados** até confirmação explícita nomeada no momento da execução; este checklist **não** autoriza W5 nem W6.
