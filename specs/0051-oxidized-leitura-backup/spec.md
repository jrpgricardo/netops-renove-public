# Leitura de backup Oxidized

**Branch**: `feature/oxidized-backup-diff`  
**Status**: leitura validada em browser com respostas controladas; não certifica Oxidized operacional

## Objetivo

Na ficha do dispositivo, mostrar o status da última coleta, listar versões e comparar duas versões com o conteúdo sensível já mascarado.

## Fontes

Consultadas em 2026-10-15, sem instalação operacional:

- Oxidized `2cac3f744942ac2fd9960ae44c80e5c852600313` — https://github.com/ytti/oxidized/blob/2cac3f744942ac2fd9960ae44c80e5c852600313/lib/oxidized/output/git.rb e `lib/oxidized/nodes.rb`
- oxidized-web `98cc07bb6c38094429c9e926cceae378f4062b5a` — https://github.com/ytti/oxidized-web/blob/98cc07bb6c38094429c9e926cceae378f4062b5a/lib/oxidized/web/webapp.rb

O master do oxidized-web não declara autenticação HTTP nativa. O Bearer que o NetOps envia não é autenticação do oxidized-web. Ele sai somente no cliente do worker, no `Authorization` do GET para a `base_url` já gravada no conector, depois da ponte de segredo. O navegador não escolhe essa URL nem recebe o valor. TLS permanece validado.

Uma instalação real precisa de uma camada à frente do oxidized-web que aceite esse Bearer. Sem essa camada, a leitura não autentica. Este incremento não altera a ponte, o TLS nem o conector de saúde, e não certifica um Oxidized operacional.

## Contrato adotado

| Leitura | Pedido | Resposta |
|---|---|---|
| Nós | `GET /nodes.json` | Lista. Cada item tem `name`, `group` (`default` se ausente), `status` e `time`. `status` é o da última coleta (`last.status`) ou `never`. Não é histórico de sucesso. |
| Versões | `GET /node/version.json?node_full=` | `node_full` é `grupo/nome` ou só `nome`. O último `/` separa o grupo. Lista com `oid` e `date`. Texto `node not found`, HTTP de erro ou saída que não é lista de objetos: histórico indisponível. |
| Blob | `GET /node/version/view.json?node=&group=&oid=` | JSON de linhas. `version not found` não é configuração. |

O diff público é calculado no NetOps, depois do mascaramento das duas versões. O diff do próprio Oxidized não é a resposta pública.

A saúde em `check.py` continua exigindo objeto com `version`. Esse objeto não é `nodes.json`. O adaptador novo rejeita objeto nesse caminho.

## Vínculo

Não há vínculo prévio no repositório. A migration `0065` grava, por dispositivo e conector Oxidized, `node_name` e `node_group` opcional. Não há associação por hostname ou IP. Sem vínculo, a ficha não afirma ausência de backup.

## Mascaramento

Coberto: atribuição de `password`, `passwd`, `secret`, `community`, `passphrase`, `token`, `private-key` e bloco PEM de chave privada. Não é mascaramento universal. Linha ou bloco fora do formato coberto é omitido. Os marcadores `[linha sensível omitida]` e `[bloco privado omitido]` não entram no diff como inclusão nem remoção. A ficha mostra o aviso separado “Comparação parcial” e informa que a ausência de diferenças não significa configurações idênticas. Configuração bruta não é persistida nem registrada.

## Validação observada

Em 2026-10-15, no checkout isolado `/opt/netops/worktrees/oxidized-ficha` da `.81`, o harness oficial do Playwright subiu Postgres e OpenBao efêmeros. A leitura do Oxidized foi substituída no browser por uma resposta JSON fictícia. A jornada passou: ficha sem vínculo, status e versões, inclusão `ntp server 10.0.0.1`, remoção `description antiga`, aviso de comparação parcial, marcadores de omissão ausentes e segredo sintético `NetopsSegredoTeste-9f3a` ausente da página.

Isso não certifica um Oxidized real. O conector de saúde não foi alterado.

## API NetOps

Permissões já existentes:

- `device.read` — ver o vínculo
- `device.update` — gravar ou remover o vínculo
- `device.raw_output.read` — status, versões e diff

Rotas: `GET|PUT|DELETE /api/devices/{id}/oxidized-node` e `POST /api/devices/{id}/oxidized-node/leitura`. O worker expõe `POST /v2/oxidized-leitura` sob a mesma ação de saída bruta.

## Aceite

1. Versões conhecidas aparecem na lista.
2. Status ausente fica “Não informado”. Indisponibilidade do conector não vira sucesso.
3. O diff mostra inclusão e remoção.
4. Segredo conhecido do teste não aparece na resposta nem no diff.
5. Sem vínculo, ou sem backend de versões, o texto correspondente aparece e nenhuma versão é simulada.
6. Outra organização não lê o vínculo.
