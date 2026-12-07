# ADR-0030 — Fronteira do worker na execução governada

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-11
**Data de proposta**: 2026-09-11 · **Data de aprovação**: 2026-09-11
**Escopo**: Incremento 5 / Corte B
**Origem**: spec `0043-automacao-governada-corte-b`; ADR-0010; Constitution I; ADR-0028

---

## Contexto

ADR-0010 estabelece worker Python isolado: **sem PostgreSQL, sem OpenBao**, autenticação só por mTLS
e claim interna. O worker **nunca** aceita `org_id` ou permissão soltos no corpo.

O Corte B introduz AWX e escrita em equipamento. O risco é usar o worker como “braço” que lê plano
no banco, resolve segredo e aplica config — o atalho que a fronteira existe para impedir.

Duas abordagens:

**Opção A — Web orquestra; worker não é o motor de escrita**:
- Web: RBAC, RLS, auditoria, catálogo, janela, launch AWX, persistência de `automation_execution`.
- Worker: permanece coleta/validação de leitura (Incremento 2). Pré/pós **de leitura** MAY reusar
  o canal mTLS existente, com claim interna, **sem** acessar tabelas `automation_*`.
- Callback AWX chega na web (ou gateway interno) com identidade de serviço; `org_id` no JSON ignorado.

**Opção B — Worker lança AWX / aplica escrita**:
- Worker precisaria de destino AWX, segredo ou estado do plano.
- Exige exceção à ADR-0010 (PG ou cofre ou segunda ponte de segredo no Python).

---

## Decisão

Adotar **Opção A**. A fronteira ADR-0010 **não é relaxada** no Corte B.

Regras:

1. Worker: sem driver PG, sem token OpenBao, sem variável de cofre, sem GRANT em `automation_*`.
2. Worker não chama API AWX e não recebe extra_vars com credencial de escrita.
3. Launch AWX ocorre na aplicação web após pré-checagens e `recordAudit` na mesma transação.
4. Callback: mTLS + claim; escopo da transação via `set_config(..., true)`; corpo não é fonte de tenant.
5. Teste de fronteira (T933/T934) é gate: import proibido deve falhar a suíte do worker.

Secret-bridge permanece **único e nomeado na web** (família ADR-0016), se D-5-B-10 confirmar
injeção no launch. Estender a exceção ao worker exige ADR novo — esta proposta recusa.

---

## Decisões PM vinculadas (aprovadas 2026-09-11)

| ID | Tema | Decisão |
|----|------|---------|
| D-5-B-09 | Callback mTLS vs outra topologia | **A** — mTLS + claim na web |
| D-5-B-10 | Secret-bridge no launch vs cofre no AWX | **A** — OpenBao + bridge; AWX não é cofre |

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Web orquestra (**proposta**) | Preserva ADR-0010; auditoria no mesmo processo do plano | Web concentra launch |
| B — Worker escritor | Aproxima Nornir da mudança | Quebra fronteira; segundo caminho de segredo |

---

## Consequências (se aprovado)

- `apps/worker/gates.sh` continua o recorte de cobertura; nenhum módulo `awx_write`.
- Contrato: `/api/internal/automacao/awx/callback` com `mutualTLS`, não cookie de usuário.
- ADR-0029 (AWX) e ADR-0032 (allowlist de escrita) complementam; não substituem esta fronteira.

---

## Rastreabilidade

- Spec `0043-automacao-governada-corte-b/spec.md` (v0.1) — SR-090, SR-099
- ADR-0010 (worker Python isolado)
- ADR-0016 (secret-bridge nomeado na web)
- ADR-0028 (módulo interno na web)
- ADR-0008 (fail-closed da trilha)
- Constitution Princípios I e III
- PRD §5
