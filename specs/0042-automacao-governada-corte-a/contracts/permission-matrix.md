# Matriz de Permissão — Automação Governada por IA — Corte A (Incremento 5)

**Status**: Aprovado · **Data**: 2026-09-06 · **Versão**: 1.0
**Aprovação**: Ricardo (PM) — 2026-09-06 — D-5-01 e D-5-02 incorporados.

Papéis referenciados conforme RBAC NetOps 1A.1 (`specs/001a1-fundacao-operacional-minima/contracts/rbac-matrix.md`).

> **Negado por padrão**: ação ausente desta tabela é negada para todos os perfis.
> Uma rota publicada no contrato sem célula definida nesta matriz é **rota morta**: o RBAC nega
> por padrão (CLAUDE.md / Constitution).

---

## Papéis do sistema (RBAC 1A.1)

| Papel | Código interno | Descrição |
|-------|---------------|-----------|
| Administrador de Plataforma | `admin_plataforma` | Gestão de usuários, orgs e ambientes |
| Gestor | `gestor` | Gestão operacional; aprovações e relatórios |
| Engenheiro | `engenheiro` | Diagnóstico, coleta, propostas de automação |
| Analista NOC | `analista_noc` | Leitura e verificações aprovadas (NOC) |
| Leitor | `leitor` | Somente leitura |

---

## Matriz de ações × papéis

Legenda: `✔` permitido · `—` negado

| Ação / Rota | `admin_plataforma` | `gestor` | `engenheiro` | `analista_noc` | `leitor` | Regra / Nota |
|-------------|:-----------------:|:-------:|:------------:|:--------------:|:-------:|------|
| `automation.plan.read` — `GET /api/automacao/planos` (listar planos do par ativo) | ✔ | ✔ | ✔ | ✔ | ✔ | RLS imposta; cada papel vê somente planos do par org+ambiente ativo |
| `automation.plan.read` — `GET /api/automacao/planos/:id` (ver plano) | ✔ | ✔ | ✔ | ✔ | ✔ | Somente planos do par ativo |
| `automation.plan.preview` — `GET /api/automacao/planos/:id/preview` (diff operacional) | ✔ | ✔ | ✔ | ✔ | ✔ | Sem config bruta nem segredo (D-5-05) |
| `automation.plan.create` — `POST /api/automacao/planos` (propor plano) | ✔ | ✔ | ✔ | — | — | D-5-01: propõem `engenheiro`, `gestor`, `admin_plataforma` |
| `automation.plan.create` — `POST /api/automacao/planos/:id/submeter` (submeter para aprovação) | ✔ | ✔ | ✔ | — | — | Mesma permissão da criação; somente o solicitante |
| `automation.plan.confirm_awareness` — `POST /api/automacao/planos/:id/confirmar_ciencia` | ✔ | ✔ | ✔ | — | — | Somente o solicitante; exige `status = rascunho` com conflitos warning |
| `automation.plan.approve` — `POST /api/automacao/planos/:id/aprovar` | ✔ | ✔ | — | — | — | D-5-02: somente `gestor` ou `admin_plataforma`; aprovador ≠ solicitante (D-5-04) |
| `automation.plan.reject` — `POST /api/automacao/planos/:id/reprovar` | ✔ | ✔ | — | — | — | D-5-02: somente `gestor` ou `admin_plataforma` |
| `automation.plan.cancel` — `POST /api/automacao/planos/:id/cancelar` | ✔ | ✔ | ✔ (próprio) | — | — | Solicitante cancela próprio plano; `gestor` e `admin_plataforma` cancelam qualquer |

---

## Regras invariantes

| Regra | Decisão | Descrição |
|-------|---------|-----------|
| Isolamento org+ambiente | Constitution II | RLS imposto no banco; `netops_app` sem `BYPASSRLS` |
| Auto-aprovação negada | D-5-02, D-5-04 | Aprovador MUST ≠ solicitante em qualquer ambiente, inclusive `dev` e `sandbox` |
| Sem bypass de sandbox | D-5-04 | Nenhum ambiente admite auto-aprovação; regra absoluta |
| Conflito impeditivo | D-5-06 | Conflito `error` → `requer_revisao`; impede aprovação direta |
| Conflito de alerta | D-5-06 | Conflito `warning` → exige `confirmar_ciencia` antes de aprovar |
| Expiração 48h | D-5-03 | `aguardando_aprovacao` expira após 48h; transição auditada |
| Plano imutável | D-5-07 | `plan_structured` nunca sobrescrito; regenerar = novo plano |
| Sem acesso worker | ADR-0010 | Worker Python sem driver PG, sem token OpenBao, sem rota para `/planos` |
| Auditoria fail-closed | Constitution III | Toda transição de estado auditada na mesma transação |
| Estado terminal imutável | SR-085 | `expirado`, `reprovado`, `aprovado`, `cancelado` não aceitam nova aprovação |

---

## Permissões declaradas em `lib/rbac/`

| Permissão | Papéis autorizados | Descrição |
|-----------|-------------------|-----------|
| `automation.plan.read` | todos | Leitura de planos do par ativo |
| `automation.plan.create` | `engenheiro`, `gestor`, `admin_plataforma` | Propor plano (D-5-01) |
| `automation.plan.preview` | todos | Ver diff operacional (D-5-05) |
| `automation.plan.confirm_awareness` | `engenheiro`, `gestor`, `admin_plataforma` | Confirmar ciência de conflito warning |
| `automation.plan.approve` | `gestor`, `admin_plataforma` | Aprovar plano (D-5-02) |
| `automation.plan.reject` | `gestor`, `admin_plataforma` | Reprovar plano (D-5-02) |
| `automation.plan.cancel` | `engenheiro` (próprio), `gestor`, `admin_plataforma` | Cancelar plano |

> Estas permissões devem ser declaradas em `lib/rbac/` com os papéis acima. O gate de
> rastreabilidade falha se alguma permissão do módulo `automacao` não tiver papel declarado.
> Piso 90% em `lib/automacao` deve ser declarado em `vitest.config.ts` (CLAUDE.md §Pisos).
