# Procedimento de recuperação — Incrementos 1A.1 e 1A.2

**Escopo**: banco de dados (PostgreSQL) e cofre de segredos (OpenBao), tratados **separadamente**,
porque falham separadamente e se recuperam separadamente.

Este documento declara, para cada perda, **o que volta e o que não volta**. A parte que não volta é a
que importa: um procedimento de recuperação que só descreve o caminho feliz leva alguém a descobrir o
irrecuperável no pior momento possível, sob pressão, sem plano.

---

## O que a plataforma guarda, e onde

| Dado | Onde vive | Recuperável de backup? |
|---|---|---|
| Organizações, ambientes, unidades | PostgreSQL | Sim |
| Usuários, perfis, sessões | PostgreSQL | Sim (sessões não precisam voltar) |
| Trilha de auditoria | PostgreSQL | Sim, até o ponto do último backup |
| **Metadados** de credencial — apelido, tipo, responsável, versão, caminho no cofre | PostgreSQL | Sim |
| **Valor** do segredo | OpenBao, e **somente** lá | Só do backup do cofre |
| Chave de assinatura da claim e dos webhooks | OpenBao (Transit), **não exportável** | **Não** — ver Caso 4 |
| **Fila local do worker** — eventos ainda não entregues | disco do contêiner do worker | **Não** — ver Caso 5 |
| Alertas, entregas de webhook, janelas de manutenção | PostgreSQL | Sim |
| Estado do agendador (`scheduled_job`) | PostgreSQL | Sim, e não precisa: ele se reagenda |

A separação é deliberada (FR-023): a plataforma nunca teve o valor do segredo. Ela guarda uma
referência. Isso é o que limita o estrago de um vazamento do banco — e é exatamente o que torna a
perda do cofre irreversível pelo lado da aplicação.

---

## Caso 1 — Perda do banco, cofre intacto

**O que volta**: tudo o que o último backup contém. Restaure o dump, aplique as migrações pendentes e
suba a aplicação.

```bash
# 1. Restaurar o dump mais recente sob o papel dono
psql "$OWNER_URL" -v ON_ERROR_STOP=1 -f <dump>.sql

# 2. Aplicar migrações que sejam posteriores ao dump
pnpm --filter web db:migrate

# 3. Conferir a capacidade de PERSISTIR, não só de conectar
#    (a rota autenticada mostra o resultado da sondagem interna)
curl -fsS http://<host>/api/health   # rasa: processo vivo
# e, autenticado, GET /api/health/components
```

**O que NÃO volta**:

- **A trilha de auditoria entre o último backup e a falha.** Esses eventos não existem em nenhum outro
  lugar — a trilha é a única cópia. Registre a lacuna: período coberto pelo backup, momento da falha,
  e a janela cega entre os dois. Uma trilha com buraco não declarado é pior que uma trilha curta.
- **As sessões ativas.** Todos os usuários precisam entrar de novo. Isso é benigno e, na verdade,
  desejável após um incidente.

**Estado que exige atenção**: segredos no cofre cujas credenciais correspondentes sumiram do banco
ficam **órfãos** — o valor existe, mas nada mais aponta para ele. Não é vazamento; é desperdício e
confusão futura. Após a restauração, compare os caminhos em `secret/metadata/org/*/env/*/credential/*`
com `select vault_path from credential` e destrua os órfãos pelo procedimento de revogação, nunca por
`DELETE` direto no cofre sem registro.

---

## Caso 2 — Perda do cofre, banco intacto

**O que volta**: nada do que importa.

**O que NÃO volta — leia antes de prometer prazo a alguém**:

> **Nenhum valor de segredo é recuperável pela plataforma.** A aplicação não tem, nunca teve e não
> pode ter cópia dos valores (FR-023, SR-008). Se o backup do cofre também estiver perdido ou
> corrompido, **todos os segredos precisam ser reprovisionados um a um**, com o valor obtido de novo
> na fonte original — o equipamento, o fabricante, o cliente.

O banco continua sabendo **o que existia**, e isso é o que torna o reprovisionamento possível em vez
de adivinhação:

```sql
-- Inventário do que precisa ser reprovisionado, por escopo
SELECT o.name AS organizacao, e.slug AS ambiente,
       c.alias, c.auth_method, u.login AS responsavel,
       c.vault_version AS ultima_versao, c.created_at
  FROM credential c
  JOIN organization o ON o.id = c.org_id
  JOIN environment  e ON e.id = c.environment_id
  JOIN app_user     u ON u.id = c.owner_user_id
 WHERE c.status = 'ativa'
 ORDER BY o.name, e.slug, c.alias;
```

**Procedimento**:

1. Restaure o cofre do backup, se houver. Confirme que ele voltou **desselado** e que a política
   `netops-app` existe — sem ela a aplicação não escreve, e o erro aparece como "cofre indisponível",
   que soa como problema de rede.
2. Se não houver backup utilizável: use o inventário acima para reprovisionar. Cada credencial passa
   pelo fluxo normal de criação, com segredo novo obtido na fonte.
3. **Não** tente "reconstruir" a versão anterior. O número da versão em `credential.vault_version`
   passa a divergir do cofre reprovisionado; corrija-o para a versão real, ou revogue a credencial
   antiga e crie uma nova. Divergência silenciosa entre banco e cofre é a origem de falhas de conexão
   que ninguém consegue explicar depois.

**Enquanto o cofre estiver fora**: a criação e a rotação de credenciais falham com `cofre_indisponivel`
e **nada é gravado no banco** — não existe credencial meio-criada. Autenticação, administração de
usuários e consulta da trilha continuam funcionando: a aplicação não lê segredo em operação normal,
então não depende do cofre para o resto.

---

## Caso 3 — Perda dos dois

Recupere **o banco primeiro**. Ele contém o inventário que torna o reprovisionamento do cofre um
procedimento em vez de um exercício de memória. Depois siga o Caso 2 a partir do passo 1.

Declare por escrito, para o cliente, três coisas: a janela de auditoria perdida, a lista de
credenciais que precisaram de segredo novo, e a data em que cada uma voltou a existir. Uma delas
provavelmente vira evento de auditoria retroativo no sistema do cliente — melhor que ele saiba pela
sua declaração do que pela descoberta.

---

## Caso 4 — Perda das chaves do Transit (claim interna e assinatura de webhook)

**O que volta**: nada, e por construção. As chaves são criadas com
`exportable=false`, propriedade **imutável** no Transit — não existe caminho de exportação nem de
backup em texto claro, nem para a aplicação nem para o administrador. É a mesma decisão que protege o
valor das credenciais, aplicada ao material que autentica a fronteira.

**O que fazer**:

1. Recrie as chaves (`openbao/bootstrap-transit.sh` e `openbao/webhook-key.sh`).
2. **Rematerialize a chave pública da claim** para o worker montar: sem isso ele recusa toda claim com
   `chave_desconhecida`, e o sintoma não diz que o problema é o cofre.
3. **Avise os receptores de webhook.** A assinatura muda; um receptor que valide assinatura passará a
   recusar os alertas, e recusará em silêncio se ninguém o avisar.

**O que NÃO é perdido**: nada de auditoria. As chaves assinam, não guardam — a trilha não depende
delas para existir.

---

## Caso 5 — Contêiner do worker destruído com eventos retidos

**Este é o caso novo do 1A.2, e o mais fácil de causar sem perceber.**

O worker não acessa o banco (ADR-0010). Quando a aplicação está indisponível, ele **retém os eventos
numa fila local em disco** — até 10.000 eventos ou 100 MB, falhando fechada no limite, sem descartar
nada. Essa fila vive no sistema de arquivos do contêiner.

**O que se perde ao destruir o contêiner com a fila cheia**: todos os eventos retidos e ainda não
entregues. Eles não existem em lugar nenhum além dali — não foram para a trilha, e por isso mesmo
estavam na fila.

**Como saber antes de destruir**:

```bash
docker compose exec worker python -c \
  "from netops_worker.ingest.queue import FilaDuravel; \
   print(FilaDuravel('/var/lib/netops/fila.db').ocupacao())"
```

Ocupação zero: destruir é seguro. Qualquer número acima disso é evento de auditoria que some.

**O que fazer quando houver fila**:

1. Restabeleça a aplicação **antes** de mexer no worker. A fila drena sozinha assim que `web:3443`
   volta a responder.
2. Se precisar recriar o contêiner mesmo assim, **preserve o volume da fila**. `docker compose down`
   sem `-v` preserva; com `-v`, não.
3. Um `docker system prune --volumes` com a instalação parada remove o volume da fila junto. Ver
   `docs/incidents/2026-08-29-prune-nao-autorizado.md` e a seção **Ações destrutivas** do
   `CLAUDE.md`.

**O que NÃO se perde**: o que já chegou à trilha. A ingestão é idempotente por `event_id`
(ADR-0013), então uma fila drenada parcialmente e reenviada não duplica nada.

---

## Caso 6 — Alertas emitidos com a trilha fora

Alertas nascem em tabela própria, **não na trilha** — se dependessem dela, o alerta de
indisponibilidade da trilha seria impossível de registrar. Eles ficam marcados com `audit_pending`
até que a drenagem os leve.

**Depois de restaurar o banco de um backup**: alertas com `audit_pending = true` que já tinham sido
drenados antes do ponto do backup **serão drenados de novo**. Isso não duplica a trilha — o
`event_id` é o mesmo, e o índice único o recusa —, mas o alerta pode ficar preso em pendente. A
consulta abaixo mostra o que sobrou:

```sql
SELECT id, component, first_seen_at, audit_pending, audit_event_id
  FROM alert WHERE audit_pending ORDER BY first_seen_at;
```

---

## O que este procedimento NÃO cobre

- **Recuperação de dados operacionais** (execução contra equipamento): não existem neste incremento.
- **W5 / W6** (recreate de volume persistente, isolamento `netops-data0`): procedimentos distintos;
  exigem confirmação explícita na execução e **não** são autorizados por este arquivo nem pelos
  scripts W4.

---

## Drill mensal (B-004 / Inc 4.1)

Verificação periódica de que o backup **restaura** — em **clone efêmero isolado** na VM Linux
(`10.0.2.10`), nunca no volume persistente de validação/produção.

| Passo | Script / artefato |
|---|---|
| Dump lógico PG (T0) | `./backup-logical.sh` → `$NETOPS_BACKUP_DIR` (default `/var/tmp/netops-backup-t0`) |
| Snapshot OpenBao | Manual, **mesmo dir fora do git**; ver notas no script e Casos 2–4 acima |
| Restore no drill (stack completo) | `./restore-drill.sh /var/tmp/…/netops-pg-….dump` com projeto `netops-drill-$TS` |
| Restore no drill (PG isolado / standalone) | `./restore-drill-standalone.sh /var/tmp/…/netops-pg-….dump` com projeto `netops-drill-pg-$TS` — **dois Postgres efêmeros**, sem dependência do Compose de validação; OpenBao **não** incluído neste modo |
| Evidência sanitizada | Stub em `docs/ops/evidence/`; regras em `docs/ops/evidence/README.md` |

- **Dry-run** (obrigatório antes da primeira execução real): `NETOPS_DRILL_DRY_RUN=1` nos dois scripts.
- **Confirmação**: restore real exige `NETOPS_DRILL_CONFIRM=1`. Alvo que parecer volume persistente
  (`pgdata` do stack de validação) é **recusado** — W4 não é W5.
- **Assinatura**: o **Operador de Plataforma** assina o stub do ciclo (`pass`/`fail`, hash, duração).
- **Gate**: **W5 permanece bloqueado** até W4 do ciclo corrente com `pass` e T0 retido (SR-041-02).

Não versionar dumps nem snapshots. Não executar `compose down -v` nem `prune` no stack persistente
como parte deste drill.

---

## Antes de precisar disto

Conferências que custam minutos e evitam descobrir o problema durante o incidente:

1. **O backup do cofre existe e está separado do backup do banco?** Guardar os dois no mesmo volume
   transforma duas falhas independentes em uma só.
2. **A fila do worker está vazia antes de qualquer manutenção nele?** É a única cópia do que ela
   guarda, e a verificação custa um comando.
3. **O drill mensal B-004 do ciclo corrente passou?** Se a resposta for não, o tempo de recuperação
   continua desconhecido — e W5 não pode avançar.
