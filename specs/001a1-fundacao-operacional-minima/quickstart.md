# Fase 1 — Guia de Validação Ponta a Ponta

**Feature**: Fundação Operacional Mínima (1A.1) · **Data**: 2026-08-26 (revisão 4)

Como subir a instalação, percorrer o vertical slice e comprovar os critérios de sucesso. Este guia
valida; não implementa.

Este incremento tem **três serviços** — aplicação, banco e cofre. Não há worker, não há PKI interna, e
**nenhum componente lê o valor de um segredo**.

---

## Pré-requisitos

- Docker e Docker Compose
- Node.js 22 LTS para rodar a suíte fora dos contêineres
- Nenhuma saída para a internet é necessária em tempo de execução

## Subir o ambiente

```bash
cp deploy/compose/.env.example deploy/compose/.env
docker compose -f deploy/compose/docker-compose.yml up -d
curl -fsS http://localhost:3000/api/health
```

## Preparar dados de exercício

```bash
OWNER_URL=postgres://netops_owner:...@localhost:5432/netops \
  pnpm --filter web db:migrate    # schema, RLS, grants da auditoria, retenção (papel dono)

# Provisionar a organização inicial e o primeiro administrador é ato administrativo,
# fora do caminho da aplicação (FR-001, SC-001, ADR-0009 · ver B-006 e B-008):
psql "$OWNER_URL" -f db/maintenance/administer_organization.sql \
  -v acao="'criar'" -v nome="'Renove Tecnologia'" -v slug="'renove'" \
  -v retencao=90 -v frescor=24 -v ambiente="'producao'" \
  -v admin_login="'admin@renove.test'" -v admin_hash="'<hash argon2id>'"
```

---

## O vertical slice, do login à trilha

Esta é a demonstração inteira do incremento, e deve caber em 10 minutos (SC-001).

### US1 — Escopo, identidade e perfis (P1)

1. Como `admin@org-a`, crie a organização, os ambientes `producao` e `laboratorio`, os usuários e os
   perfis **por ambiente**. Registre uma unidade operacional.
2. Como `leitor@org-a/laboratorio`, tente qualquer ação de escrita.
3. Como `engenheiro@org-a/laboratorio` — apenas Leitor em `producao` — alterne o escopo.
4. Sendo o único administrador, tente remover **e** rebaixar o próprio perfil.
5. Envie uma requisição com cabeçalho de encaminhamento vindo de origem não declarada.

**Esperado**: a ação do Leitor é negada, o recurso não é revelado, e a negativa aparece em
`/api/audit`. Ao alternar para `producao`, permissões e dados listados mudam junto. Remoção e
rebaixamento do último administrador são recusados. O cabeçalho de origem não declarada é ignorado.
Nada de `org-b` aparece em nenhum momento, por nenhum filtro.

### US2 — Auditoria append-only mínima (P2)

1. Confirme em `/api/audit` que cada ação da US1 tem registro.
2. Tente `PATCH` e `DELETE` em `/api/audit`, e procure qualquer rota de descarte.
3. Exporte a trilha como Gestor.
4. Execute o processo administrativo de descarte sobre registros vencidos.
5. **Injete falha na escrita da trilha** e tente criar um usuário.

**Esperado**: as rotas de alteração e descarte não existem — 404, não 403. A exportação retorna apenas
ambientes acessíveis, mascarada, e é ela própria registrada. O descarte grava o evento correspondente,
ele próprio não descartável.

No passo 5, a criação do usuário **falha e nada é gravado** — nem o usuário, nem meio registro. É a
transação compartilhada de FR-047: não existe caminho em que a operação tenha sucesso e o registro
dela não exista. É a garantia que, sem ela, exigiria sondagem, alerta e runbook para ser aproximada.

### US3 — Cofre e credenciais (P3)

1. Como `engenheiro@org-a/laboratorio`, crie uma credencial de cada tipo.
2. Reabra, liste, exporte e consulte pela API.
3. Como `analista`, tente criar e rotacionar. Rotacione uma credencial como Engenheiro.
4. Com o token de política do `laboratorio`, tente ler caminho de `producao`.
5. **Consulte a trilha do próprio OpenBao** ao fim de toda a suíte.

**Esperado**: nenhuma superfície devolve o segredo. No cofre,
`bao kv get netops/org-a/laboratorio/credentials/<id>` mostra o segredo; no banco, `credential` mostra
apenas `vault_path` e `vault_version`. A tentativa do Analista é negada e auditada. O cofre nega o
caminho do outro ambiente.

No passo 5, a trilha do OpenBao mostra **escritas, e zero leituras de valor** originadas pela
plataforma. É o que comprova SC-009: a aplicação escreve o segredo uma vez e não tem caminho de volta.

---

## Suíte automatizada

```bash
pnpm --filter web test:unit
pnpm --filter web test:integration    # Testcontainers: RLS, auditoria, atomicidade
pnpm --filter web test:e2e            # Playwright: o vertical slice
pnpm test:contract                    # contratos e as ausências declaradas
pnpm scan:secrets                     # varredura das superfícies (SC-004)
pnpm coverage:gate                    # piso de plan.md: 70% global, 90% nos módulos críticos
pnpm trace:check                      # rastreabilidade requisito ↔ tarefa nos dois sentidos
```

## Mapa de comprovação

| Critério | Como comprovar |
|---|---|
| SC-001 · vertical slice ≤ 10 min | Cronometrar US1, US2 e US3 encadeadas com usuário real |
| SC-002 · toda ação de FR-012 auditada | `test:integration` percorre a lista de FR-012 |
| SC-003 · auditoria imutável | `UPDATE`/`DELETE` falham por privilégio; descarte gera evento não descartável |
| SC-004 · zero segredo exposto | `scan:secrets` sobre respostas, HTML, logs e exportações |
| SC-005 · isolamento entre organizações e ambientes | Cada leitura repetida como `org-b` e como `org-a/producao`, esperando vazio |
| SC-009 · nenhum componente lê segredo | Trilha do OpenBao: escritas sim, leituras de valor zero |
| SC-010 · piso de cobertura | `coverage:gate` no CI |
| SC-019 · operação revertida sem registro | `audit-atomicity.spec.ts` com falha injetada na escrita da trilha |

## Encerrar

```bash
docker compose -f deploy/compose/docker-compose.yml down -v
```
