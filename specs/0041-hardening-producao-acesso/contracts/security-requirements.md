# Requisitos de segurança — Incremento 4.1 Hardening de Produção e Acesso

Fonte normativa para `spec.md` (SR-041-*) e revisão pontual de SR-010 (1A.1).  
Decisões PM **D1–D7** aprovadas em **2026-09-05**. Planejamento apenas — sem implementação neste marco.

**ADR**: adendo à [ADR-0018](../../../docs/adr/0018-egress-do-worker-sob-allowlist-do-host.md) para B-019 (D5) — texto do adendo por outro agente; este contrato só exige o efeito de segurança.  
**Backlog fechado neste incremento (planejado)**: B-005, B-004, B-017, B-019 e P0 login/sessão.

## Escopo e limites

- Inclui: jornada de login/sessão (P0 + B-005), anti-vazamento no estado sem escopo (D2), drill de restore (B-004/D4), migração de volume PG (B-017/D3), INPUT host em `netops-data0` (B-019).
- Exclui: LLM real / DPA; AWX / Automação Governada; escrita em equipamento; pré-autorização de W5/W6 (D7); volume vazio como estratégia de instalação persistente (D3).

## SR (spec 4.1)

| ID | Requisito |
|---|---|
| SR-041-01 | Evidência do drill mensal de restauração (B-004) MUST NOT conter valores de cofre, senha, token, certificado ou segredo de sessão; apenas metadados sanitizados (data, duração, pass/fail, referência/hash do artefato, assinatura). |
| SR-041-02 | Execução destrutiva B-017 (W5) MUST permanecer bloqueada até B-004 (W4) aprovado no **ciclo corrente**, com backup T0 validado e **retido**. W5 e W6 exigem confirmação explícita no momento da execução (D7); W6 MUST NOT ocorrer no mesmo dia civil que W5. |
| SR-041-03 | Estado explícito **sem escopo** (zero pares org+ambiente autorizados) MUST NÃO revelar nomes, contagens nem existência de outras organizações (D2 / B-005). Alinhado a FR-006 estado (b) do Incremento 1A.1. |
| SR-041-03b | Pares no seletor/login MUST excluir ambientes com `status ≠ ativo` e organizações com `status ≠ ativa` (decisão PM 2026-09-06). |
| SR-041-04 | Falha de infraestrutura em `POST /api/auth/login` e `GET /api/session/scope` MUST devolver erro estruturado `erro_interno` (HTTP 500 coerente), sem SQL, stack, mensagem de driver, DSN ou detalhe que diferencie causa interna (DB vs cofre etc.) — P0. |
| SR-041-05 | Política de host INPUT em `-i netops-data0` MUST espelhar a intenção da bridge de borda: negar SSH e demais serviços do host à aplicação; MUST preservar alcance a PostgreSQL (:5432) e OpenBao (:8200) (B-019; adendo ADR-0018). |
| SR-041-06 | Detecção navegador vs cliente API (D1 / B-005) MUST usar `303 See Other` + `Location` para navegador e `204 No Content` sem corpo para API. MUST NOT usar `204` + `Location` como mecanismo de redirect de navegador. |

## P0 — Login e sessão (`erro_interno`)

| Rota | Falha de infra | Resposta exigida |
|---|---|---|
| `POST /api/auth/login` | Pool/DB/indisponibilidade no caminho de autenticação | `500` + corpo com `error: erro_interno` (ou equivalente contratual); sem detalhe interno |
| `GET /api/session/scope` | Idem no caminho de listagem de pares | Idem; alinhado ao padrão sanitizado do PUT de scope quando existir |

Credenciais inválidas, bloqueio progressivo e limites de taxa **permanecem** indistinguíveis entre si no que diz respeito a enumeração (SR-010 legado). O P0 **não** altera a mensagem genérica de `401`/`429` de autenticação falha.

## B-005 — Anti-vazamento e destino pós-login

### Detecção de cliente (D1)

| Cliente | Como se identifica (contrato) | Sucesso de login |
|---|---|---|
| Navegador | `Accept` indicando HTML **ou** cabeçalho `X-NetOps-Client: browser` | `303 See Other` + `Location` |
| API / programático | Demais clientes autenticáveis por esta rota | `204 No Content`, sem corpo; cookie de sessão; **sem** depender de `Location` |

### Três destinos (pares org+ambiente ativos e autorizados)

| Pares | Destino `Location` (navegador) | Notas de segurança |
|---|---|---|
| N > 1 | `/escopo` (seletor) | Plataforma não escolhe tenant |
| N = 1 | home já escopada desse par | Sem seletor de um item |
| N = 0 | `/sem-escopo` | Sessão **válida** + estado explícito; UI/API de escopo não vazam outras orgs |

## SR-010 — Nota de revisão (D2)

**Mantém-se**: respostas de autenticação/autorização MUST NOT permitir enumeração de usuários, organizações, ambientes ou credenciais a partir de credencial inválida; limites de taxa de SR-010 (1A.1) permanecem.

**Revisão 4.1 (D2 / B-005)**: usuário com **credenciais válidas** e **zero pares** org+ambiente ativos/autorizados MUST NOT ser tratado como `401` “credencial-like”. MUST receber **sessão válida** e estado explícito **sem escopo** (`/sem-escopo` no navegador; API `204` com sessão sem par ativo). Isso evita o oráculo que confunde “senha errada” com “perfil ausente”, sem revelar existência de outras organizações.

Credencial inválida continua `401` genérico, indistinguível de usuário inexistente.

## B-017 / B-004 — Segurança operacional

| Tema | Requisito |
|---|---|
| B-004 (D4) | Drill **mensal** de restore em **clone efêmero isolado** na VM Linux; evidência sanitizada **assinada** pelo **Operador de Plataforma**. Drill falho bloqueia W5 até novo ciclo aprovado. |
| B-017 (D3) | Após recreate do volume PG (`POSTGRES_USER=netops_boot`), MUST restaurar **dump validado**. MUST NOT promover instalação persistente a partir de volume vazio. T0 validado permanece retido; não é apagado no rollback. |
| Gate W5 | Só após W4 aprovado no ciclo corrente + T0 retido + confirmação explícita na execução (D7). |
| Gate W6 | Confirmação explícita na execução; **não** no mesmo dia civil que W5 (D7). |

## B-019 — INPUT host `netops-data0`

- Regra equivalente à política de INPUT da bridge de borda, casando `-i netops-data0`.
- Allowlist do host aplica-se igualmente; exceções nomeadas apenas para serviços que a aplicação precisa (PostgreSQL, OpenBao).
- Casos de regressão MUST provar: SSH/outros serviços do host via data0 **negados**; PG e OpenBao **alcançáveis**; regressão edge/worker intacta.
- Mudança material de firewall: exige adendo ADR-0018 (D5) + confirmação explícita W6 — não pré-autorizada neste documento.

## Fail-closed (resumo)

| Cenário | Comportamento |
|---|---|
| Infra caída em login / GET scope | `erro_interno`; sem vazamento de detalhe |
| Zero pares, credencial OK | Sessão + sem escopo; sem vazamento cross-org |
| Drill B-004 falhou | W5 bloqueado |
| W5/W6 sem confirmação explícita | Não executar |
| W6 no mesmo dia civil que W5 | Proibido |

## Gates sugeridos (planejamento)

- E2E B-005: 1 / N / 0 pares + cliente API `204`
- Anti-leak estado `/sem-escopo` (sem nomes/contagens/existência de outras orgs)
- Injeção de falha P0 → `erro_interno` em login e GET scope
- Checklist/evidência drill B-004 (assinatura Operador de Plataforma)
- Pós-W5: `pg_roles` sem super/bypass em `netops_owner`
- Pós-W6: `test_isolation.sh` com data0 (SSH negado; PG/OpenBao ok)
