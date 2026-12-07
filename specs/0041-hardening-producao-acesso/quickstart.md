# Quickstart — Hardening de Produção e Acesso (Incremento 4.1)

**Feature**: Hardening de produção e experiência de acesso · **Data**: 2026-09-05  
**Status**: documentação de instalação e ponteiros operacionais — **sem** autorizar W4–W6 neste arquivo  
**Referências**: [spec.md](./spec.md) · [deploy/compose/maintenance/RECOVERY.md](../../deploy/compose/maintenance/RECOVERY.md) · [docs/runbooks/acesso-e-bootstrap-admin.md](../../docs/runbooks/acesso-e-bootstrap-admin.md) · [docs/backlog.md](../../docs/backlog.md) (B-004, B-017)

Este guia cobre o caminho do **instalador** após o Compose subir: saúde da aplicação, bootstrap do primeiro administrador e onde encontrar o drill de backup e o runbook de volume. **Não** executa ações destrutivas. Comandos de recreate, `compose down -v`, prune ou mudança de firewall exigem confirmação explícita **no momento da execução** (D7) e não devem ser tratados como “rodar agora”.

---

## Pré-requisitos

- Compose da instalação alvo já provisionado (PG, OpenBao, web; worker conforme o perfil).
- Credenciais administrativas fora do repositório (TTY / cofre operacional).
- Para qualquer passo marcado **confirmação obrigatória**: Operador de Plataforma + responsável pelo produto no ciclo corrente.

---

## 1. Saúde da aplicação

A rota canônica da web é **`GET /api/health`** (não usar `/api/healthz` neste caminho — SC-006 / FR-007).

```bash
# Rasa: processo vivo (ajuste host/porta ao ambiente)
curl -fsS "http://<host>:3000/api/health"
# Resposta esperada: JSON com "status": "ok"
```

Para conferir capacidade de **persistir** (não só conectar), usar o caminho autenticado de componentes descrito em `RECOVERY.md`:

```bash
# Requer cookie de sessão válido (após bootstrap + login)
curl -fsS -b session.cookie "http://<host>:3000/api/health/components"
```

Falha nesta rota autenticada bloqueia promoção e drills até a causa ser tratada. O cookie pode ser obtido via `POST /api/auth/login` (§2.1).

---

## 2. Bootstrap do primeiro administrador

O provisionamento inicial de organização + ambiente + administrador **não** passa pela UI no MVP on-premises. Usar o script administrativo existente (documentar apenas — **não alterar** código neste incremento W1).

Runbook curto (ponteiros + invariantes): [`docs/runbooks/acesso-e-bootstrap-admin.md`](../../docs/runbooks/acesso-e-bootstrap-admin.md).

| Artefato | Papel |
|---|---|
| `db/maintenance/provision_demo_org.sh` | Wrapper bash; **sem argumentos**; segredo só via TTY do processo Node |
| `db/maintenance/provision_demo_org.ts` | Implementação TypeScript invocada pelo wrapper |
| `deploy/compose/maintenance/RECOVERY.md` | Saúde autenticada, restore e o que a recuperação cobre |

### Sequência (instalação nova)

1. Compose no ar; `GET /api/health` ok (§1).
2. Migrações aplicadas com papel dono (conforme guia do incremento em vigor) — **antes** do provisionador.
3. Na raiz do repositório, com banco alcançável e TTY interativo:

```bash
./db/maintenance/provision_demo_org.sh
```

4. Informar login e senha **apenas** no prompt do TTY (nunca em argv, log, ticket ou `.env` versionado).
5. Confirmar que o script termina sem imprimir o segredo; guardar credenciais no cofre operacional fora do repositório.

Invariantes:

- O wrapper **não** lê nem imprime o segredo; entrada interativa no TTY.
- Não versionar `.env` com senhas; não colar valores em evidências ou tickets.
- Após o bootstrap, validar login (§2.1). Destinos 1/N/0 (B-005) fecham em W3; até lá, health + script + login bem-sucedido bastam para “instalação mínima”.

### 2.1 Acesso pós-bootstrap (contrato D1 / B-005)

`POST /api/auth/login` distingue cliente **navegador** vs **API** (detalhe em `contracts/product-api-v1-41-auth.yaml` e `contracts/security-requirements.md`):

| Cliente | Como identificar | Resposta esperada (W3) |
|---|---|---|
| Navegador | `Accept` HTML e/ou `X-NetOps-Client: browser` | **`303 See Other`** + `Location` |
| API / programático | Demais clientes | **`204 No Content`**, sem corpo; cookie de sessão; **sem** depender de `Location` |

Destinos `Location` (somente navegador, após sessão criada):

> **Terminologia**: "pares org+ambiente" é o conceito de domínio; o campo JSON de wire é **`scopes`**
> (contrato `product-api-v1-41-auth.yaml`, Opção A 2026-09-06 — nunca `pairs` como chave JSON).

| Pares org+ambiente | Destino |
|---|---|
| 1 | Escopo desse par |
| N (>1) | Seletor de escopo |
| 0 | Estado **sem escopo** (`/sem-escopo`); sessão válida; UI **não** revela outras orgs (D2) |

**Proibido**: usar `204` + `Location` como redirect de navegador.

---

## 3. Ponteiro — Drill B-004 (W4)

**Decisão D4**: drill **mensal**, em **clone efêmero isolado** na VM Linux `10.0.2.10`, evidência **sanitizada**, assinada pelo **Operador de Plataforma**.

Procedimento de recuperação (o que volta / o que não volta):  
→ [`deploy/compose/maintenance/RECOVERY.md`](../../deploy/compose/maintenance/RECOVERY.md)

Este quickstart **não** lista comandos de restore como execução imediata. O drill:

1. Exige janela e host autorizados (VM Linux ligada e confirmada).
2. Restaura em clone isolado — **não** no volume persistente de produção/piloto.
   - Modo completo: `restore-drill.sh` (inclui validação com Compose e OpenBao).
   - Modo standalone PG: `restore-drill-standalone.sh` (dois Postgres efêmeros, sem dependência do Compose de validação; OpenBao não incluído — registrar `N/A` no campo `openbao` da evidência).
3. Arquiva evidência sob `docs/ops/evidence/` (metadados apenas; ver [data-model.md](./data-model.md)).
4. **Confirmação obrigatória** do ciclo W4 antes de liberar W5 (SR-041-02 / FR-008).

Se o drill falhar, W5 permanece **bloqueado** até novo ciclo aprovado.

---

## 4. Ponteiro — Runbook B-017 (W5)

**Decisão D3**: após recreate do volume PG, restaurar **dump validado** no volume novo. **Proibido** tratar volume vazio como estratégia de migração em ambiente persistente.

Sequência conceitual (runbook completo a materializar nas tasks; aqui só o mapa):

1. Pré-checagens + backup **T0** validado e **retido**.
2. **W4 aprovado no ciclo corrente**.
3. **Confirmação explícita W5** no momento da execução (D7) — este documento **não** pré-autoriza.
4. Recreate com `POSTGRES_USER=netops_boot` → restore do dump → migrações → assert `pg_roles`.
5. Rollback: voltar ao artefato T0; **T0 não é apagado**.

Detalhe de papéis e invariantes: [data-model.md](./data-model.md). Backlog: **B-017**.

---

## 5. Ponteiro — Isolamento data0 (W6)

Pacote **B-019** / W6: INPUT em `netops-data0` (adendo ADR-0018).

- **Não** no mesmo dia civil que W5.
- **Confirmação explícita** na execução (D7).
- Sem `docker system prune`, `volume prune` ou `compose down -v` sem confirmação **nomeada** na execução.

---

## O que este quickstart não autoriza

| Ação | Estado |
|---|---|
| W5 (recreate volume / restore persistente) | Bloqueado até W4 ciclo corrente + T0 + confirmação D7 |
| W6 (firewall data0) | Bloqueado até confirmação D7 em dia distinto de W5 |
| `docker * prune`, `compose down -v`, apagar T0 | **Proibido** sem autorização explícita nomeada |
| Volume vazio em persistente | **Fora de escopo** (D3) |

---

## Critérios mínimos pós-instalação (instalador)

- [ ] `GET /api/health` responde sem erro de processo.
- [ ] Bootstrap admin via `provision_demo_org.sh` concluído sem expor segredo em log.
- [ ] Operador conhece D1: navegador `303`+`Location` vs API `204` (e onde está o contrato).
- [ ] Operador sabe onde está `RECOVERY.md` e que o drill B-004 é mensal em clone efêmero.
- [ ] Nenhum comando destrutivo foi executado “porque estava no quickstart”.
