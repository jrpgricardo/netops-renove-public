# Roteiro de demonstração — Incremento 1B, Saúde de Conectores

**O que esta demonstração prova** (SC-013 a SC-018), e por que cada passo existe. Nenhum passo é
simulação: os conectores são serviços HTTPS de verdade, a fronteira entre aplicação e worker é mTLS
real, e o segredo atravessa o canal que a ADR-0016 nomeia.

**Ambiente**: VM Linux homologada. Docker Desktop e OrbStack não servem — a garantia de isolamento
por IP não vale neles, e uma demonstração feita ali provaria outra coisa.

---

## 0. Preparo

```bash
cd deploy/compose
./pki/issue.sh                       # CA interna e certificados de serviço
./openbao/bootstrap-transit.sh ./claim-keys
docker compose up -d
```

No `.env`, declare os destinos que **esta instalação** autoriza para verificação:

```
CONNECTOR_ALLOWLIST=.cliente.test,nautobot.exemplo.com
```

**Falha fechada**: lista vazia ou ausente recusa todo destino. O contrário — "sem lista, tudo
liberado" — transformaria esquecer de configurar em permitir tudo, no exato ponto em que o valor de
uma credencial atravessa a fronteira.

E, **no host**, a allowlist de rede (`deploy/host-firewall/connector-allowlist.conf`):

```
dns 192.0.2.53
destino 198.51.100.0/24 443
```

```bash
sudo deploy/host-firewall/netops-isolation.sh apply
```

**São duas camadas, e nenhuma cobre a outra.** `CONNECTOR_ALLOWLIST` (por host, na aplicação)
responde "posso resolver o segredo?"; o arquivo do host (por CIDR e porta) responde "o pacote pode
sair?". A segunda continua valendo mesmo que a primeira tenha um defeito. Divergência entre elas
aparece como conector que resolve e não conecta — `indisponivel`, no painel.

---

## 1. Registrar os dois conectores — SC-013

```bash
curl -sS -X POST http://localhost:3000/api/connectors \
  -H 'content-type: application/json' -b "netops_session=$SESSAO" \
  -d '{"kind":"nautobot","baseUrl":"https://nautobot.cliente.test","credentialId":"<uuid>"}'

curl -sS -X POST http://localhost:3000/api/connectors \
  -H 'content-type: application/json' -b "netops_session=$SESSAO" \
  -d '{"kind":"oxidized","baseUrl":"https://oxidized.cliente.test","credentialId":"<uuid>"}'
```

**Esperado**: `201` nos dois, com `id`, `kind`, `base_url` e `status: "ativo"`.

O corpo **não tem campo de segredo**, e não é omissão: o conector referencia uma credencial que já
vive no cofre. Não existe caminho para registrar um valor aqui.

---

## 2. Endereço com credencial embutida é recusado NA GRAVAÇÃO — SC-013

```bash
curl -sS -X POST http://localhost:3000/api/connectors \
  -H 'content-type: application/json' -b "netops_session=$SESSAO" \
  -d '{"kind":"nautobot","baseUrl":"https://admin:senha@nautobot.cliente.test","credentialId":"<uuid>"}'
```

**Esperado**: `422` com `{"error":"endereco_invalido:credencial_embutida"}`.

**Repare no que a resposta NÃO traz**: o endereço recusado. Ecoá-lo devolveria a senha na resposta
HTTP, no log de acesso e no relato do chamado — três lugares fora do cofre. A mensagem descreve a
**regra**, nunca o valor recebido.

O mesmo vale para `?token=` na query, e a recusa acontece **duas vezes**: na aplicação, para a
mensagem ser legível, e no banco (`connector_sem_credencial_embutida`, migração 0021), que é a
garantia — vale para script administrativo e migração futura.

```bash
psql -c "insert into connector (org_id, environment_id, kind, base_url, credential_id)
         values ('<org>','<env>','nautobot','https://u:s@host/','<cred>')"
# ERROR: new row violates check constraint "connector_sem_credencial_embutida"
```

---

## 3. Os sete estados, lado a lado — SC-014

```bash
deploy/compose/tests/validar-conector-1b.sh
```

O script sobe um **conector simulado** com certificado emitido pela CA da instalação e exercita cada
estado contra o comportamento dele — não contra um `if` do classificador:

| Caminho do simulado | Estado | Por que é distinto |
|---|---|---|
| `/ok` | `disponivel` | — |
| `/401` | `falha_autenticacao` | "você não é quem diz ser" → rotacionar credencial |
| `/403` | `autorizacao_insuficiente` | "você é, mas não pode" → ajustar perfil. **Não rotacione** |
| `/lixo` | `resposta_invalida` | O serviço está DE PÉ e respondeu outra coisa |
| `/antigo` | `resposta_invalida` | Versão abaixo da mínima, **com a versão observada** no erro |
| `/lento` | `tempo_limite` | Atendeu e não respondeu a tempo |
| certificado vencido | `erro_tls` | **Não é indisponibilidade** — o serviço pode estar perfeito |

Os dois estados que mais custam confundir aparecem juntos de propósito:

- `erro_tls` vs `indisponivel`: apresentar certificado como serviço fora manda o operador olhar o
  serviço enquanto o problema é a PKI.
- `falha_autenticacao` vs `autorizacao_insuficiente`: confundi-las faz alguém rotacionar uma
  credencial perfeitamente boa.

Os sete também são exercidos contra um servidor HTTPS real, com certificado real e um **vencido de
verdade**, em `apps/worker/tests/test_connector_estados_reais.py`.

---

## 4. Duas falhas sem alerta, e a terceira com — SC-016

```bash
for i in 1 2 3; do
  curl -sS -X POST http://localhost:3000/api/connectors/$ID/check -b "netops_session=$SESSAO"
done
```

**Esperado**:

| Verificação | `consecutive_failures` | `alert_opened` |
|---|---|---|
| 1ª | 1 | `false` |
| 2ª | 2 | `false` |
| 3ª | 3 | **`true`** |
| 4ª | 4 | `false` — o alerta já está aberto |

Duas falhas não alertam **de propósito**: um reinício do lado do cliente ou uma janela curta produzem
duas e se resolvem sozinhas. Alertar na primeira criaria ruído, e alerta com ruído é alerta que se
aprende a ignorar.

A quarta não abre um segundo: a desduplicação é por `(componente, assunto, escopo)`. O `assunto`
nasceu na migração 0022 — sem ele, **dois conectores em falha no mesmo ambiente colapsariam num
alerta só**, e o segundo ficaria invisível.

```sql
select component, subject_id, severity, state from alert where component = 'conector';
```

`erro_tls` e `falha_autenticacao` abrem como `critico` (pedem ação humana); os demais como `atencao`.

---

## 5. O alerta encerra na primeira verificação boa — SC-016

```bash
curl -sS -X POST http://localhost:3000/api/connectors/$ID/check -b "netops_session=$SESSAO"
```

**Esperado**: `alert_resolved: true`, `consecutive_failures: 0`, e no banco `state = 'resolvido'` com
`resolved_at` preenchido.

Não há botão de "silenciar": um alerta que se cala sem o problema sumir é o que ensina a ignorar o
próximo.

---

## 6. Um evento por verificação, e nenhum segredo — SC-015, SC-018

```sql
select action, outcome, params_masked
  from audit_log
 where action like 'connector.%'
 order by occurred_at desc limit 10;
```

**Esperado**, por verificação: **dois** eventos — `connector.secret_access` (a exceção da ADR-0016) e
`connector.check` (o resultado).

O que `params_masked` contém, e só isso:

| Ação | Campos |
|---|---|
| `connector.secret_access` | `connector_id`, `credential_id`, `purpose` |
| `connector.check` | `connector_id`, `state`, `duration_ms`, `sanitized_error` |

**Não há `vault_path`, `secret`, `token` nem `value` em lugar nenhum** — a máscara é por lista de
permissão por ação: campo não declarado não chega à trilha, então esquecer de declarar omite, nunca
vaza.

Toda **negativa** também vira evento, com `outcome = 'negado'`, e sobrevive à recusa: a ponte devolve
a recusa em vez de lançá-la, porque uma exceção reverteria a transação e levaria o registro junto.

---

## 7. A rota de sincronização NÃO existe — SC-017

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/connectors/$ID/sync
# 404
```

Um `404` de rota inexistente é fraco como prova: alguém pode adicionar a rota amanhã. A garantia é o
teste que **falha no dia em que ela aparecer**:

```bash
pnpm --filter web vitest run tests/contract/connector-absences.spec.ts
```

Ele varre `app/api/`, a matriz de permissão e o cliente Python, e reprova qualquer rota, ação ou
método de escrita com nome de sincronização, importação, backup ou envio de configuração. O worker faz
**um `GET`** por verificação e não tem `post`, `put`, `patch` nem `delete`.

---

## 8. A fronteira, com os próprios olhos — SC-017

```bash
deploy/compose/tests/validar-conector-1b.sh
```

Doze casos, contra contêineres reais:

| # | O que prova |
|---|---|
| 1 | Sem certificado de cliente, o handshake é recusado **antes** de qualquer rota |
| 2 | Com mTLS e sem claim: `401` — atravessar o handshake não é ser autorizado |
| 3 | Claim sem `connector.check`: `403` — verificar é permissão própria |
| 4 | Claim de sistema (sem escopo): `403` — conector é de um tenant |
| 5 | Destino em texto claro: `400` — a credencial não sai por canal não cifrado |
| 6–10 | A verificação atravessa e classifica o simulado pelo comportamento dele |
| 11 | O erro que volta não carrega segredo, cabeçalho nem caminho interno |
| 12 | O worker **continua** sem alcançar cofre e banco (ADR-0010 intacta) |

E a política de isolamento, com 22 casos:

```bash
sudo deploy/host-firewall/tests/test_isolation.sh
```

Entre eles, os que nasceram em T334: destino fora da allowlist recusado **de imediato** (timeout não
prova recusa); DNS só para o resolvedor declarado; `web → worker:8443` alcançável; e o worker **sem**
acesso ao SSH do host — um caminho que a política prometia fechado desde o 1A.2 e que só o INPUT
fecha, porque tráfego de contêiner para o próprio host nunca passa pelo FORWARD.

O caso 12 é o que impede a exceção da ADR-0016 de virar erosão: o 1B deu à **aplicação** um caminho de
leitura, e não ao worker. Se algum dia o worker alcançar o cofre, este caso reprova.

---

## O que esta demonstração deixa explícito que NÃO existe

- Nenhuma rota obtém ou devolve o valor de uma credencial.
- Nenhum segundo módulo importa `lib/connectors/secret-bridge.ts` — provado por teste que varre a
  árvore inteira.
- A interface `Vault` continua **sem método de leitura**: um `read()` ali seria chamável por qualquer
  módulo, e a garantia viraria disciplina de revisão.
- Nenhuma sincronização, importação, backup ou alteração de configuração no sistema do cliente.
