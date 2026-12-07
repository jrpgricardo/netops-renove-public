# Runbook — Automação Governada (Corte A · Incremento 5)

**Quando usar:** operação em `/automacao` e nas rotas `/api/automacao/planos`*.
O Corte A **propõe, pré-visualiza e aprova** planos — **não** envia comando a
equipamento, **não** integra AWX, **não** executa mudança de configuração e
**não** usa LLM real nem tool-use (ADR-0028; mock interno apenas).

**Fontes:** `specs/0042-automacao-governada-corte-a/` · ADR-0028 ·
`contracts/api-automacao-governada-v1.yaml` · `permission-matrix.md`.

## Papéis (D-5-01 / D-5-02)


| Papel                     | Propor / submeter | Aprovar / reprovar |
| ------------------------- | ----------------- | ------------------ |
| `admin_plataforma`        | sim               | sim                |
| `gestor`                  | sim               | sim                |
| `engenheiro`              | sim               | não                |
| `analista_noc` / `leitor` | não               | não                |


**Quatro olhos:** o aprovador **MUST** ser distinto do solicitante em qualquer
ambiente (inclui `dev`/`sandbox`). Não há bypass de autoaprovação.

**Quatro olhos (B-023):** solicitante **não** aprova nem reprova o próprio
plano. Ambas as tentativas → `403 auto_aprovacao_negada` + evento auditado.

**Expiração (D-5-03):** plano em `aguardando_aprovacao` com `expires_at` vencido
não aceita **aprovar** nem **reprovar** (`409 plano_expirado`); o job
`automation_plan_expire` (15 min) promove a `expirado` com auditoria.

## Jornada na UI

1. Lista em `/automacao` (escopo = par org+ambiente ativo).
2. Criar proposta → pipeline interno → status `rascunho` ou `requer_revisao`.
3. Abrir detalhe → **Preview** (linguagem operacional; sem config bruta/segredo).
4. Se conflito *warning*: **Confirmar ciência** antes de submeter.
5. **Submeter** → `aguardando_aprovacao` com TTL **48 h**.
6. Outro usuário com permissão de aprovação → **Aprovar** ou **Reprovar**
  com `justificativa` (campo canônico; não usar `justification`).
7. Corte A **termina** em `aprovado` / `reprovado` / `expirado` / `cancelado`.
  Nada é aplicado ao equipamento.

Estado vazio esperado: *“Ainda não há planos neste escopo”* — não é falha.

## Sintomas e primeiras verificações


| Sintoma                             | Código / causa típica                             | Primeira verificação                    |
| ----------------------------------- | ------------------------------------------------- | --------------------------------------- |
| 403 ao listar/criar                 | sem `automation.plan.*`                           | membership + matriz Inc. 5              |
| 403 ao aprovar                      | sem `automation.plan.approve` ou papel inadequado | perfil no **banco** (não cookie)        |
| Recusa autoaprovação / auto-reprovação | `auto_aprovacao_negada` | solicitante ≠ ator (B-023) |
| Preview adulterado / divergente | `preview_hash_divergente` | B-024: criar **novo** plano |
| Plano não submete | conflito *error* / ciência pendente | preview + conflitos no detalhe |
| 409 / plano parado | `plano_expirado`, `conflito_imperativo_pendente` | TTL 48h; novo plano se imutável |
| Lista vazia com planos “existentes” | escopo org/env errado ou RLS | ambiente ativo na sessão |
| Preview “estranho” | `preview_hash` / diff canônico | hash ≡ `hashPreview(diff_lines)` em runtime |

Mensagens genéricas na UI → status HTTP e `code` da API; **nunca** o mesmo
usuário aprova ou reprova o próprio plano.

## TTL 48 h e expiração

- Ao submeter, `expires_at = now() + 48h`.
- Job `automation_plan_expire` (migração 0037 + runner) move pendentes vencidos
para `expirado` com auditoria no escopo do plano.
- **Frequência canônica: 15 minutos** (`AUTOMATION_EXPIRE_INTERVAL_MS` em
`lib/scheduler/runner.ts`). Janela máxima de atraso entre vencimento real e
transição para `expirado` ≤ 15 min. O laço geral do agendador corre a cada
~30 s, mas o job só toma trabalho quando `next_run_at ≤ now()`, que avança
15 min a cada execução.
- O intervalo **não** está gravado em `scheduled_job` (tabela sem coluna de
frequência por design — ADR-0015); é declarado em `rotinasPadrao()` via
`intervalMs: AUTOMATION_EXPIRE_INTERVAL_MS`.
- Para verificar quando o job rodará a seguir:
  ```sql
  SELECT name, next_run_at, last_ok_at, consecutive_failures
    FROM scheduled_job
   WHERE name = 'automation_plan_expire';
  ```

Plano expirado **não** se reabre: nova proposta.

## Paginação

Contrato: listagem aceita `page` (e limites do OpenAPI). Na UI Corte A a lista
é a do escopo ativo; se a API devolver página parcial, avance `page` —
não assuma que “só há N planos” sem esgotar páginas.

## Auditoria (falha fechada)

- Mutações críticas gravam `recordAudit` **na mesma transação**.
- Falha ao auditar **reverte** a operação.
- Campos na trilha passam por allowlist de redação (`lib/audit/redact.ts`);
campo não declarado **não** entra na trilha.
- Negativa de autorização deve **sobreviver** à resposta (não lançar de forma
que o rollback apague o evento).



## *O que este runbook **não** cobre*

- *AWX, execução remota, escrita em equipamento*
- *LLM real / tool-use / prompts de produção*
- *W5/W6 de liberação, merge ou alteração de firewall/credenciais*



## Referências rápidas

- Quickstart API: `specs/0042-automacao-governada-corte-a/quickstart.md`
- OpenAPI: `specs/0042-automacao-governada-corte-a/contracts/api-automacao-governada-v1.yaml`
- B-023 / B-024: resolvidos em 2026-09-10 (histórico em `docs/backlog.md`)

