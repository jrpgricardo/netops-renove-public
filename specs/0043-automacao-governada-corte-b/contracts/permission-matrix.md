# Permission matrix — Automação Governada Corte B (API v2)

**Status**: Aprovado pelo PM · **Data**: 2026-09-11 · **Versão**: 1.0  
**Aprovação**: Ricardo (PM) — D-5-B-01…10 e ADRs 0029–0032  
**Contrato**: `api-automacao-governada-v2.yaml`  
**Papéis**: RBAC NetOps 1A.1 (`specs/001a1-fundacao-operacional-minima/contracts/rbac-matrix.md`).

> **Negado por padrão**: ação ausente desta tabela é negada para todos os perfis.  
> Rota publicada sem célula = **rota morta**. **Zero células `?`** nesta versão.

Herdado do Corte A (inalterado): `automation.plan.read|create|preview|confirm_awareness|approve|reject|cancel`.  
**B-027 (aprovado)**: respostas de leitura para papel `leitor` **omitirão** `intent_text` (implementação no pacote UX/API — não neste marco de código).

---

## Permissões novas

| Permissão | Papéis autorizados | Descrição |
|-----------|--------------------|-----------|
| `automation.catalog.read` | todos | Listar/ler playbooks do par ativo |
| `automation.catalog.publish` | `admin_plataforma` | Publicar/versionar catálogo (D-5-B-05 **A**) |
| `automation.plan.execute` | `admin_plataforma`, `gestor` | Disparar execução de plano `aprovado` (D-5-B-01 **A**) |
| `automation.execution.read` | todos | Ler execuções do par |
| `automation.execution.cancel` | `admin_plataforma`, `gestor` | Cancelar job / sinalizar AWX (mesmo conjunto de execute) |
| `automation.execution.rollback` | `admin_plataforma`, `gestor` | Disparar compensação **humana** quando o playbook exigir (D-5-B-04 **C**) |
| `automation.window.read` | todos | Ler janelas do par |
| `automation.window.manage` | `admin_plataforma`, `gestor` | Criar/encerrar janela |
| `automation.vendor_limit.read` | `admin_plataforma`, `gestor`, `engenheiro` | Ler limites |
| `automation.vendor_limit.manage` | `admin_plataforma` | Alterar limites por fornecedor |

### Regras de aplicação (não são células de matriz)

| Regra | Decisão |
|-------|---------|
| Executor ≠ solicitante do plano | D-5-B-02 **B** — geral; **exceção** lab RouterOS SC-134 → **ADR-0039** |
| Engenheiro não executa / não cancela / não faz rollback | D-5-B-01 **A** |
| Fora da janela → `409 fora_da_janela` | D-5-B-03 **A** |
| Exceção de janela | Rollback **automático** já declarado, após falha de pós-validação de execução **ativa**, pode correr fora da janela |
| Rollback automático vs humano | Campo do playbook (D-5-B-04 **C**); automático não exige célula de usuário no disparo do sistema |
| Piloto vendors/classes | Somente `cisco_ios_xe`+`vlan` e `fortios`+`firewall_policy` (D-5-B-06) |

Callback AWX **não** é rota de sessão cookie: identidade interna mTLS + claim (D-5-B-09 **A**, SR-099). Sem célula de papel de usuário.

---

## Matriz rota × papel

| Ação / Rota | `admin_plataforma` | `gestor` | `engenheiro` | `analista_noc` | `leitor` | Nota |
|-------------|:------------------:|:--------:|:------------:|:--------------:|:--------:|------|
| `GET /api/automacao/catalogo/playbooks` | ✔ | ✔ | ✔ | ✔ | ✔ | RLS par |
| `GET /api/automacao/catalogo/playbooks/{id}` | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `POST /api/automacao/catalogo/playbooks` | ✔ | — | — | — | — | D-5-B-05 **A** |
| `POST /api/automacao/planos/{id}/executar` | ✔ | ✔ | — | — | — | D-5-B-01 **A**; segregação D-5-B-02 **B** |
| `GET /api/automacao/execucoes` | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `GET /api/automacao/execucoes/{id}` | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `POST /api/automacao/execucoes/{id}/cancelar` | ✔ | ✔ | — | — | — | mesmo conjunto de execute |
| `POST /api/automacao/execucoes/{id}/rollback` | ✔ | ✔ | — | — | — | disparo humano; auto via job interno |
| `GET /api/automacao/janelas` | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `POST /api/automacao/janelas` | ✔ | ✔ | — | — | — | |
| `GET /api/automacao/limites-escrita` | ✔ | ✔ | ✔ | — | — | |
| `PUT /api/automacao/limites-escrita` | ✔ | — | — | — | — | deny-by-default; só piloto D-5-B-06 |
| `POST /api/internal/automacao/awx/callback` | — | — | — | — | — | mTLS interno; não cookie |

Negativa: 403 + evento `automation.execution.denied` (ou equivalente) **antes** da resposta, fail-closed.

`packages/contracts/rbac-matrix.md` e o motor `ACTIONS`/`MATRIX` sincronizam neste pacote
(W5-CorteB / T925). Rotas HTTP App Router de execução/AWX ficam para W6/W7-CorteB.
