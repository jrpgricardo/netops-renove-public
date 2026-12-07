# Quality Checklist: Copiloto IA — Plano e implementação futura

**Purpose**: Gates de qualidade específicos do Incremento 4
**Created**: 2026-09-02
**Plan**: [plan.md](../plan.md)

## Architecture & Security

- [ ] ADR-0023 e ADR-0024 com status **Aceita** antes do merge de código
- [ ] Nenhum import de secret-bridge, vault read ou worker client em `lib/copilot/**`
- [ ] Retriever catalog frozen — novo domínio exige ADR ou emenda 0023
- [ ] Lista allowlist redaction revisada junto a cada retriever novo

## Tests (antes de declarar convergido)

- [ ] `copilot-isolation.spec.ts` — org A/B conversa e fatos
- [ ] `copilot-rbac-denial.spec.ts` — copilot.query + domínios
- [ ] `copilot-redaction.spec.ts` — fixtures com padrões segredo
- [ ] `copilot-audit-fail-closed.spec.ts`
- [ ] `copilot-envelope.spec.ts` — schema Zod facts/inferences/unavailable
- [ ] Gateway mock — zero chamada HTTP externa no CI
- [ ] gitleaks limpo após fixtures efêmeras

## Coverage

- [ ] Piso **90%** em `lib/copilot/**` declarado em `vitest.config.ts` com gate
- [ ] Demonstração de reprovação documentada (padrão T108)

## UX / Accessibility

- [ ] Rótulos textuais Fato / Inferência / Indisponível (não só cor)
- [ ] correlation_id copiável
- [ ] axe sem violações críticas — critérios em [ux-spec.md](../ux-spec.md) §7
- [ ] Estado vazio, loading, gateway indisponível, negação RBAC

## Contracts

- [ ] `product-api-v1-4.yaml` ↔ rotas implementadas
- [ ] `rbac-matrix-4.md` ↔ `route-permission-parity-4.spec.ts`
- [ ] traceability spec↔tasks incremento 4

## Out of scope verification

- [ ] Nenhuma rota POST mutável adicionada pelo Copiloto
- [ ] Nenhum teste contra equipamento real ou Nautobot live
- [ ] Recomendações sem payload executável (review estático CI)

## CI futuro (backlog B-021 proposto)

- [ ] Avaliar inclusão de eval Likert SC-005 no gate noturno VM
