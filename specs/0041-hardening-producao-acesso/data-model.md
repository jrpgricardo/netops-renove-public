# Modelo de Dados — Incremento 4.1 (operacional)

**Feature**: Hardening de produção e experiência de acesso · **Data**: 2026-09-05  
**Status**: sem entidades de domínio novas · invariantes operacionais e metadados de evidência  
**Referências**: [spec.md](./spec.md) · B-017 / migração `0018` · ADR-0027 · [RECOVERY.md](../../deploy/compose/maintenance/RECOVERY.md)

Este incremento **não** introduz tabelas de produto (sem `CREATE TABLE` de domínio). O “modelo” abaixo fixa papéis PostgreSQL pós-B-017, uso em runtime e o esquema **fora do banco** para evidências de drill (B-004).

---

## Escopo

| Inclui | Não inclui |
|---|---|
| Invariantes de papéis PG (`netops_boot`, `netops_owner`, `netops_app`, `netops_admin`) | Novas entidades de negócio |
| Metadados de evidência de drill (filesystem) | Colunas novas em `audit_log` / org / user |
| Relação W4 → W5 com dump validado (D3) | Persistência de segredos ou dumps no repositório |

Regras transversais da constituição (par org+ambiente, RLS, trilha somente-adição, sem valor de segredo) **permanecem** — o 4.1 não as relaxa.

---

## Papéis PostgreSQL (pós B-017 / ADR-0027)

Instalação **persistente** alinhada à 0018 exige volume nascido (ou recriado) com bootstrap correto.

### `netops_boot`

| Atributo | Regra |
|---|---|
| Função | Usuário de **bootstrap do cluster** (`POSTGRES_USER` em volume novo) |
| Runtime | **Não** é papel de aplicação, admin de expurgo nem URL de serviço |
| Ciclo de vida | Aplica migrações no init; não participa do pool da web |

Volume legado com `POSTGRES_USER=netops_owner` impede rebaixar o boot user (`oid = 10`). Remediação = recreate + restore (W5), nunca “meia 0018”.

### `netops_owner`

| Atributo | Regra |
|---|---|
| Após 0018 completa | **`NOSUPERUSER`** e **`NOBYPASSRLS`** |
| Runtime | **Nenhum** serviço usa este papel em produção |
| Assert pós-W5 | `pg_roles`: `rolsuper = false` e `rolbypassrls = false` (SC-002) |

Se ainda for SUPERUSER, a instalação **não** está promovível (bloqueador B-017).

### `netops_app`

| Atributo | Regra |
|---|---|
| Função | Papel da aplicação web (pool / `DATABASE_URL`) |
| RLS | Sujeito às políticas; **sem** `BYPASSRLS` |
| Escopo | `set_config` de org/ambiente por transação |

### `netops_admin`

| Atributo | Regra |
|---|---|
| Função | Provisionamento administrativo e expurgo (`DATABASE_ADMIN_URL`) |
| BYPASSRLS | Exceção **declarada** (B-016): necessário para scripts que atravessam políticas de `organization` |
| SUPERUSER | **Não** |

### Matriz resumida

| Papel | SUPERUSER | BYPASSRLS | Uso típico |
|---|---|---|---|
| `netops_boot` | sim (bootstrap) | n/a runtime | init / migrate no volume novo |
| `netops_owner` | **não** (pós-0018) | **não** | dono lógico; não runtime |
| `netops_app` | não | não | web |
| `netops_admin` | não | sim (declarado) | admin SQL / retenção |

---

## Restore em volume persistente (D3)

Não há entidade “backup” no domínio. Operacionalmente:

1. Artefato T0 (dump PG + artefato de cofre conforme `RECOVERY.md`) **validado** e **retido**.
2. Volume novo com `netops_boot`.
3. **Restore do dump validado** — não “subir vazio e recriar tenants à mão” em piloto/produção.
4. Migrações posteriores ao ponto do dump; assert de papéis.

Falha no restore → rollback para T0; T0 permanece retido.

---

## Evidência de drill (B-004 / D4) — fora do banco

Preferência: filesystem sob **`docs/ops/evidence/`** (ou subpasta datada do ciclo). **Não** gravar valores de segredo, dumps completos, tokens, `.env` ou saídas de `psql` com dados sensíveis no repositório.

### Metadados obrigatórios (FR-002 / SR-041-01)

| Campo | Descrição |
|---|---|
| `data` (ISO / data civil) | Quando o drill ocorreu |
| `operador` | Identificação do **Operador de Plataforma** (assinatura) |
| `duracao` | RTO medido ponta a ponta (início → health ok no clone) |
| `resultado` | `pass` \| `fail` |
| `artefato_ref` | Hash e/ou caminho operacional do backup testado (não o conteúdo) |
| `ambiente` | Clone efêmero isolado; host alvo: VM Linux `10.0.2.10` |
| `notas` | Lacunas (ex.: janela de auditoria não coberta pelo dump), sem payloads |

### Proibições na evidência

- Senhas, tokens, chaves, trechos de vault, connection strings com credencial.
- Dump SQL ou snapshot de cofre versionados “para facilitar”.
- Dados de tenant de produção além do necessário para identificar o **artefato** (hash/caminho).

Assinatura: registro explícito do Operador de Plataforma no arquivo de evidência do ciclo (nome + data). Falha no drill → W5 bloqueado até novo W4 aprovado.

---

## Relação com o domínio existente

Login/sessão/escopo (B-005, D1–D2) usam entidades já modeladas em 1A.1 (`user`, `user_membership`, organização/ambiente). O 4.1 altera **comportamento de API/UI** e permite `session.active_org_id` / `active_env_id` **NULL** em conjunto (migração `0032_session_escopo_opcional.sql`) para estado sem escopo — **adendo a FR-006 / FR-049 do 1A.1** (estados a/b). Nomes no seletor vêm de `user_scopes_detail` (`0033` + `0034_scopes_only_active_env.sql`): apenas org `ativa` e ambiente `ativo`.
