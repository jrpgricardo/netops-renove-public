# Runbook — rotação da chave de assinatura da claim interna

**T121/T122 · ADR-0010.** Chave `netops-claim` no motor **Transit** do OpenBao.

## O que está em jogo

A claim interna é o que a aplicação assina para dizer ao worker *"esta identidade eu já verifiquei"*.
Se a chave for comprometida, alguém que a tivesse poderia forjar identidade e escopo — e a fronteira
autenticada viraria decoração.

**A chave privada nunca sai do cofre.** Ela é criada com `exportable=false` e
`allow_plaintext_backup=false`, propriedades **imutáveis**: nem a aplicação, nem o operador, nem um
token root conseguem exportá-la. Todo procedimento abaixo respeita isso — **nenhum passo pede, exporta
ou copia a chave privada**, nem mesmo na recuperação.

O worker verifica com a chave **pública**, montada como arquivo somente leitura. Pública não é segredo.

## Quando rotacionar

- **Programado**: a cada 90 dias, ou conforme a política da instalação.
- **Imediato**: suspeita de comprometimento do token da aplicação, do cofre, ou de acesso indevido ao
  host que roda a aplicação.

Rotacionar **não invalida** claims em voo — elas expiram sozinhas em 30 s. É por isso que a chave
pública anterior fica retida por alguns minutos, e não por causa de uma janela de risco.

## Ordem segura

A ordem importa. Materializar a chave pública **antes** de o worker precisar dela é o que impede uma
janela em que a aplicação já assina com `v(n+1)` e o worker só conhece `vn`.

```bash
# 1. ROTACIONAR no Transit. A versão sobe; a anterior continua existindo.
BAO_ADDR=... BAO_TOKEN=<admin> \
  curl -sS -f -X POST -H "X-Vault-Token: $BAO_TOKEN" \
  "$BAO_ADDR/v1/transit/keys/netops-claim/rotate"

# 2. MATERIALIZAR as chaves públicas — TODAS as versões vigentes, não só a nova.
#    O script grava um arquivo por versão em deploy/compose/claim-keys/.
BAO_ADDR=... BAO_TOKEN=<admin> \
  ./deploy/compose/openbao/bootstrap-transit.sh deploy/compose/claim-keys

# 3. CONFERIR que a nova versão está no disco, ao lado da anterior.
ls -1 deploy/compose/claim-keys/
#   netops-claim.v1.pub
#   netops-claim.v2.pub   <- nova

# 4. RECARREGAR o worker. A montagem é somente leitura e o processo lê as chaves
#    na partida; sem reinício, ele continua com o conjunto antigo em memória.
docker compose -f deploy/compose/docker-compose.yml restart worker

# 5. VALIDAR emissão e validação, ponta a ponta.
#    A claim nova precisa trazer kid da versão nova E ser aceita pelo worker.
```

**A aplicação não precisa reiniciar**: ela consulta a versão corrente no cofre e a memoriza. Depois de
uma rotação, a primeira assinatura volta com a versão nova e o emissor reassina uma vez com o `kid`
correto — comportamento coberto por teste. Reiniciar a aplicação é opcional e apenas acelera isso.

## Retenção da chave pública anterior

**Mantenha a versão anterior por, no mínimo, 5 minutos** após a rotação.

O TTL da claim é de **30 s**, e o worker aplica tolerância de relógio de **±60 s** — uma claim emitida
imediatamente antes da rotação pode ser apresentada até ~90 s depois. Cinco minutos dá folga
confortável sem manter material antigo indefinidamente.

Remover a versão anterior cedo demais produz `chave_desconhecida` em requisições legítimas, e o
sintoma não aponta para a causa: parece problema de identidade, e é problema de janela.

Depois da janela, remover o arquivo antigo é opcional. Chave pública não é segredo; o motivo de
removê-la é higiene, não risco.

## Sintomas e diagnóstico de `chave_desconhecida`

O worker recusa com `chave_desconhecida` quando o `kid` do token não corresponde a nenhuma chave
pública montada. **A recusa é correta** — o problema está sempre na distribuição do material público.

| Sintoma | Causa provável | Verificação | Ação |
|---|---|---|---|
| Recusa começa logo após rotação | Passo 2 ou 4 não foi executado | `ls deploy/compose/claim-keys/` e comparar com `latest_version` no cofre | Rodar o passo 2 e reiniciar o worker |
| Recusa intermitente logo após rotação | Chave anterior removida cedo demais | Ver se só as claims mais antigas falham | Restaurar a versão anterior; aguardar a janela |
| Recusa total, sem rotação recente | Volume não montado, ou vazio | `docker compose exec worker ls /etc/netops/claim-keys` | Conferir a montagem `:ro` no compose |
| Recusa em uma instalação só | Chave de outra instalação, ou `aud` divergente | Comparar `CLAIM_AUDIENCE` com o `aud` emitido | Corrigir a variável, não a chave |

```bash
# Qual versão o cofre considera corrente
curl -sS -H "X-Vault-Token: $BAO_TOKEN" "$BAO_ADDR/v1/transit/keys/netops-claim" \
  | python3 -c 'import json,sys; print("latest_version:", json.load(sys.stdin)["data"]["latest_version"])'

# Quais versões o worker conhece
docker compose -f deploy/compose/docker-compose.yml exec worker ls -1 /etc/netops/claim-keys
```

Os dois números precisam bater — com a versão anterior ainda presente durante a janela.

## Rollback e recuperação — sem exportar chave privada

**Não existe "voltar a chave anterior".** O Transit não desfaz rotação, e não há caminho de exportação
para restaurar material. Isso é desenho, não limitação: uma chave que pode ser restaurada de um backup
em texto claro é uma chave que pode ser roubada de um backup em texto claro.

O que existe:

| Situação | Recuperação |
|---|---|
| Rotação feita, worker recusando | **Avançar, não voltar**: materializar as públicas (passo 2) e reiniciar o worker (passo 4) |
| Chave pública perdida do disco | Regenerar do cofre com o passo 2 — o material público sempre pode ser relido |
| Chave `netops-claim` apagada por engano | Criar de novo com `bootstrap-transit.sh` e materializar. Claims em voo (≤90 s) falham; nada além disso se perde |
| Cofre indisponível | A aplicação **não emite claim** e o preflight devolve `cofre_indisponivel`. Falha fechada: sem claim, nada atravessa a fronteira. Restabelecer o cofre é o caminho — não existe modo degradado |

**Nunca** contorne recusa de claim desabilitando a verificação no worker. Um worker que aceita claim
não verificada aceita qualquer alegação de identidade e escopo, e é exatamente o que a fronteira
existe para impedir.

## O que NUNCA registrar

Ao diagnosticar, **não** cole em ticket, chat, log ou anexo:

- **o token da claim** — ele é a credencial em voo; quem o tiver, durante a janela de validade, age
  como a identidade que ele carrega;
- **o token do cofre** (`BAO_TOKEN`), em nenhuma variante;
- **certificados de serviço, chaves privadas ou qualquer conteúdo de `deploy/compose/pki/`**;
- **valores de segredo** de qualquer origem.

O que pode ser registrado, e basta para diagnosticar: o **`kid`** do token, o **motivo da recusa**
(`chave_desconhecida`, `expirada`, `audiencia_incorreta`, `assinatura_invalida`), o `correlation_id`, e
a lista de versões presentes no disco. Nenhum desses é segredo, e juntos apontam a causa.

Se um token aparecer num log por engano: **rotacione a chave**. É mais barato que avaliar quem leu.
