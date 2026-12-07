# Quickstart — Endurecimento e Fronteira de Execução (1A.2)

**Data**: 2026-08-27 · **Fase 1** do [plan.md](./plan.md)

Como verificar, de ponta a ponta, que o incremento entregou o que promete. Cada cenário abaixo
corresponde a uma propriedade que só existe se alguém a exercitar — e várias delas são **negativas**: o
que se comprova é que algo **não** acontece.

Este é guia de validação, não de implementação. Os detalhes de modelo estão em
[data-model.md](./data-model.md) e os de interface em [`contracts/`](./contracts/).

## Pré-requisitos

- 1A.1 convergido e funcionando — este incremento consome, sem reconstruir.
- Quatro serviços de pé: aplicação, PostgreSQL, OpenBao e **worker**.
- Autoridade certificadora interna emitida **antes** de subir a instalação, com certificado de serviço
  para a aplicação e para o worker (`deploy/compose/pki/`), montados em **somente leitura**. Nenhum
  contêiner emite a própria identidade.
- **O worker não alcança o cofre**: sem rota de rede, sem token, sem `BAO_ADDR`, sem variável de
  ambiente (ADR-0010). Sua saída na rede interna vai apenas para a aplicação, em `web:3443`.
- **Cada identidade registrada em `service_identity`** pelo script administrativo. Emitir o certificado
  não basta: sem a linha, a fronteira recusa tudo, corretamente e sem que ninguém entenda por quê.
- Um par organização+ambiente provisionado, como manda FR-001 do 1A.1 — por script administrativo.

```bash
# Sobe a instalação completa, agora com quatro serviços
docker compose -f deploy/compose/docker-compose.yml up -d

# Confirma que o worker subiu e se declara pronto (probe-v2)
curl -fsS --cert deploy/compose/pki/app.crt --key deploy/compose/pki/app.key \
     --cacert deploy/compose/pki/ca.crt https://worker:8443/healthz
```

---

## 1 · A fronteira recusa quem não deveria passar (FR-032, FR-034, SC-007)

O ponto não é que a conexão autenticada funciona — é que as quatro formas de falhar são
**distinguíveis**, e nenhuma se apresenta como indisponibilidade.

```bash
# a) sem certificado — recusa no estabelecimento do canal
curl -sS --cacert deploy/compose/pki/ca.crt https://worker:8443/v2/capabilities

# b) certificado de outra autoridade
curl -sS --cert /tmp/outra-ca/cliente.crt --key /tmp/outra-ca/cliente.key \
     --cacert deploy/compose/pki/ca.crt https://worker:8443/v2/capabilities

# c) certificado expirado
# d) certificado revogado
```

**Esperado**: cada caso encerra o canal, e o que a plataforma apresenta ao operador é **erro de
certificado com ação corretiva** — jamais "worker indisponível". Confundir os dois faria alguém
reiniciar um serviço saudável enquanto o problema é uma data de validade.

**Também verificar**: certificado a 30 dias do vencimento gera alerta; a 7 dias, alerta crítico.

**Deriva de relógio — estado próprio, não falha de certificado** (ADR-0012):

```bash
# Desloca o relógio do worker além da tolerância de ±60 s
docker compose exec worker date -s "+3 minutes"
curl -fsS -b "$COOKIE" https://app/api/health/components | jq '.components.tempo'
```

**Esperado**: componente `tempo` em estado `deriva`, **distinto** de falha de certificado. A confusão
que isso evita é concreta: relógio adiantado produz "certificado ainda não válido", e o operador
renovaria um certificado perfeitamente válido enquanto o problema é NTP.

---

## 1b · A identidade é verificada do lado certo (FR-019, FR-033, ADR-0010)

Quem consulta `service_identity` é a **aplicação**. O worker valida a cadeia mTLS e a **claim interna
assinada**, e nada mais.

```bash
# O worker não fala com o banco: nem variável de conexão, nem driver
docker compose exec worker env | grep -i -E 'postgres|database|pg' || echo "nenhuma — correto"
docker compose exec worker python -c "import psycopg" 2>&1 | tail -1
```

**Esperado**: nenhuma variável de conexão, e o import falha. A ausência é a propriedade — não é
configuração que alguém possa ligar depois sem que o teste perceba.

```bash
# Claim forjada no corpo: o worker precisa ignorar
curl -sS --cert app.crt --key app.key --cacert ca.crt \
     "https://worker:8443/v2/capabilities?org_id=<organização B>" \
     -H "X-Service-Claim: <claim válida, escopo A>" 
```

**Esperado**: o worker age no escopo da **claim**, não no do corpo, e a divergência vira recusa
registrada em escopo de sistema. Aceitar o corpo transformaria a fronteira autenticada em fronteira
decorativa.

---

## 2 · O preflight verifica sem ler (FR-035, SR-008, SC-009)

**O preflight é operação da aplicação contra o cofre.** O worker não participa: ele não alcança o cofre
e não tem rota de preflight (ADR-0010, revisão de 2026-08-27; `probe-v2`). Quem consulta é a aplicação,
com o cliente sem caminho de leitura que o 1A.1 já entrega.

```bash
# Preflight sobre uma credencial existente — rota de produto, sob preflight.run
curl -fsS -b "$COOKIE" -X POST https://app/api/preflight \
     -H 'content-type: application/json' \
     -d '{"credential_ref": "<caminho>", "scope": {...}}'
```

**Esperado**: quatro desfechos distintos — `apto`, `referência inexistente`, `política negou`, `cofre
indisponível`. Distinguir os três últimos importa: quem recebe "não deu" não sabe se cria a credencial,
ajusta a política ou chama o pessoal de infraestrutura.

**A verificação que fecha o cenário** é na trilha do **próprio cofre**, não na nossa:

```bash
docker compose exec openbao cat /vault/logs/audit.log \
  | jq 'select(.request.operation=="read" and (.request.path|startswith("secret/data/")))'
```

**Esperado**: **nenhuma linha de leitura de valor**, para nenhuma política — a da aplicação inclusive.
Se aparecer uma, o preflight materializou o segredo e SR-008 caiu. O que deve aparecer são as operações
de **verificação de existência e de política**, que não resolvem valor.

**A ausência do lado do worker é mais forte, e se comprova de outro jeito**: não há política de worker
no cofre para inspecionar, porque não há token de worker. A garantia não é "ele tem permissão de menos"
— é que não existe caminho.

```bash
# O worker não recebe nada do cofre
docker compose exec worker env | grep -iE 'bao|vault' || echo "nenhuma — correto"
```

---

## 3 · Recusa do worker chega à trilha com o escopo certo (FR-019, FR-020, SC-006)

Três casos, três destinos:

| Situação | Escopo esperado |
|---|---|
| Canal não autenticado ou identidade desconhecida | **escopo de sistema**, dados mínimos, sem organização nem ambiente |
| Identidade e escopo verificados | escopo verificado |
| Remetente alega organização diferente da verificada | **escopo de sistema, com a divergência anotada** |

O terceiro é o que mais importa: um evento gravado no escopo *alegado* seria um tenant escrevendo na
trilha de outro. A verificação existe para que isso seja impossível, não improvável.

```sql
-- Sob o papel dono, conferindo o que chegou
SELECT action, org_id, environment_id, params_masked
  FROM audit_log
 WHERE action LIKE 'worker.%'
 ORDER BY occurred_at DESC LIMIT 10;
```

---

## 4 · Falha fechada estendida (FR-021, SR-006)

O 1A.1 já garante falha fechada por transação compartilhada. Aqui se verifica o caso que **não**
compartilha transação.

```bash
# Derruba a capacidade de gravar na trilha, sem derrubar o banco
docker compose exec postgres psql -U netops_owner -d netops \
  -c "REVOKE INSERT ON audit_log FROM netops_app;"
```

**Esperado**:
- operação crítica pela aplicação → **recusada imediatamente**, sem esperar confirmação — SR-006 não
  admite janela em que uma operação crítica tenha sucesso sem registro possível;
- **alerta ~2 s depois**, quando a sondagem repetida confirma (ADR-0012). Bloquear é imediato, alertar
  é confirmado — a separação evita falso positivo a cada reconexão de pool sem abrir janela de risco;
- recusa originada no worker → **retida** e reenviada quando a ingestão voltar;
- o reenvio **não duplica** o evento, por `event_id` UUID v7 (ADR-0013);
- o alerta aponta o runbook.

**O caso difícil do reenvio**, que precisa de teste próprio: a ingestão **grava e a resposta se perde**.
O worker reenvia sem saber, e a trilha não permite apagar duplicata. O esperado é `202` com
`duplicates: 1` — nunca `409`, que o worker leria como erro e tentaria de novo, num laço.

**Fila do worker no limite** (ADR-0010):

```bash
# Mantém a ingestão fora até a fila passar de 80% da capacidade
```

**Esperado**: alerta preventivo aos 80%; ao atingir 10.000 eventos ou 100 MB, o worker **recusa
trabalho novo** — falha fechada. **Nenhum evento descartado em silêncio**: descartar perderia a recusa
de identidade forjada durante a indisponibilidade, que é o cenário que FR-021 existe para cobrir.

```bash
# Restabelece e confirma que os eventos retidos chegaram — uma vez cada
docker compose exec postgres psql -U netops_owner -d netops \
  -c "GRANT INSERT ON audit_log TO netops_app;"
```

**O que não deve existir**: qualquer forma de desligar a falha fechada para "restaurar
disponibilidade". O runbook precisa dizer isso explicitamente, porque é a tentação óbvia de quem está
com o sistema parado às 3h.

---

## 5 · Retenção por tipo, e a regra que não inverte (FR-017, FR-018, SC-011)

```bash
# Sobrescrita com prazo MAIOR que o padrão
curl -fsS -X PUT https://app/api/retention-policies \
     -H 'content-type: application/json' -b "$COOKIE" \
     -d '{"scopeKind": "alert", "retentionDays": 3650}'

# Sobrescrita com prazo MENOR — não deve encurtar
curl -fsS -X PUT https://app/api/retention-policies \
     -H 'content-type: application/json' -b "$COOKIE" \
     -d '{"scopeKind": "audit_event", "retentionDays": 7}'
```

**Esperado**: prevalece sempre o prazo **mais longo** aplicável. A segunda chamada não pode reduzir a
retenção da trilha — retenção não é meio de contornar imutabilidade.

**Expurgo**: sessões encerradas e registros de execução vencidos são descartados conforme a política do
**seu tipo**, com o resultado na trilha. Descarte interrompido no meio registra o que efetivamente saiu.

---

## 6 · Alerta chega ao painel e ao webhook (FR-043, D2)

```bash
# Configura o destino, por par organização+ambiente
curl -fsS -X POST https://app/api/webhooks -b "$COOKIE" \
     -d '{"url": "https://receptor.interno/alertas", "timeoutMs": 5000, "maxAttempts": 5}'
```

**Esperado**, provocando indisponibilidade da trilha:

1. alerta visível **no painel** — o operador não depende de canal externo para saber;
2. entrega tentada no webhook, com backoff entre tentativas;
3. **estado de entrega consultável**: saiu, falhou, está tentando, desistiu;
4. payload **sanitizado** — metadado de alerta, nunca conteúdo de auditoria nem valor de segredo;
5. destino fora da allowlist → **não é enviado**.

**Permissão**: configurar destino exige `webhook.manage`, e **não** `org.update`. Quem corrige o fuso da
organização não ganha, com isso, a capacidade de apontar os alertas para um host de sua escolha.

**A drenagem, que fecha o ciclo** (H4): com a trilha fora, o alerta nasce marcado `audit_pending`.
Quando ela volta:

```bash
curl -fsS -b "$COOKIE" https://app/api/alerts | jq '.[] | {id, audit_pending, gap}'
```

**Esperado**: `audit_pending` zerado, o evento na trilha **uma vez só** — drenar duas vezes não
duplica, pelo mesmo `event_id` —, e a **lacuna temporal visível** na consulta. Uma trilha sem buraco
aparente, mas com buraco real, é pior que uma lacuna assumida.

**Reconhecer e resolver**: as duas transições são auditadas na **mesma transação** (FR-047). Falha ao
gravar reverte a transição — um reconhecimento sem registro não prova que alguém viu.

**Isolamento**: um alerta da organização A jamais alcança o endpoint da organização B. Vale testar com
dois tenants configurados, e não confiar em que o filtro está certo.

---

## 7 · Saúde dos quatro componentes (FR-039, FR-042)

```bash
curl -fsS -b "$COOKIE" https://app/api/health/components | jq
```

**Esperado**: cofre, worker, banco e trilha, cada um com estado e **momento da última verificação**. A
sondagem confirma a capacidade de **persistir**, não só a conectividade — o 1A.1 já faz isso para o
banco, e aqui o worker entra na mesma superfície.

Cenário decisivo, herdado do 1A.1 e ainda válido: banco aceitando conexão e incapaz de gravar. A
sondagem tem de acusar, embora o `select 1` responda.

---

## 8 · Disponibilidade medida na janela acordada (FR-038, FR-041, SC-012)

**Esperado**: as metas — 99% do plano de controle, 99,9% da trilha — são calculadas **somente** dentro
da janela 8x5, no fuso configurado do cliente, excluindo manutenção aprovada.

O fuso vem de `organization.timezone` (IANA, obrigatório, padrão `America/Sao_Paulo`).

Vale conferir quatro coisas que costumam passar batido:

- indisponibilidade **fora** da janela não conta para a meta, mas **aparece** no histórico — uma trilha
  que cai toda madrugada e volta às 8h atinge 100% na janela e está claramente quebrada;
- manutenção aprovada é declarada **antes**; excluída retroativamente, vira desculpa;
- a janela é **parâmetro**, não constante embutida: mudar para 24x7 não pode exigir reescrever a
  medição;
- **mudar o fuso não recalcula o passado**. Métricas guardam a janela e o fuso vigentes na medição;
  recalcular reinterpretaria períodos já medidos, e um que estava dentro da meta poderia sair dela por
  uma mudança de sede.

**O número que precisa estar à vista**: 99,9% em 8x5 são cerca de **13 minutos por trimestre**; em
24x7, seriam cerca de **2 minutos**. Migrar a janela para 24x7 depois não é mudar um parâmetro — é
tornar a meta seis vezes mais estrita.

---

## 9 · B-002 — a troca de escopo mora em um lugar só

```bash
grep -rn "switchScope" apps/web/
```

**Esperado**: ou a rota `PUT /api/session/scope` chama `switchScope`, ou o método não existe mais. O
que não pode permanecer são duas descrições da mesma regra — elas divergem na primeira alteração que
tocar só uma.

Com a consolidação, `lib/auth/session.ts` volta ao piso de 90% dos módulos críticos.

---

## Gates

Os oito do 1A.1 continuam valendo, com dois acréscimos:

| Gate | Comando |
|---|---|
| Tipos, lint, unidade, integração, contrato, rastreabilidade, cobertura, segredos | como no 1A.1 |
| **Testes do worker** | `pytest apps/worker` |
| **Paridade rota ↔ matriz** | parte de `test:contract` — rota sem célula é rota morta |
| **E2e com acessibilidade** | `pnpm --filter web test:e2e` |

Piso de cobertura mantido: 70% global, 90% em `lib/{scope,rbac,audit,vault,retention,alerting}` e nos
módulos do worker.
