# ADR-0016 — Resolução de segredo para verificação de conector

**Status**: Aceita · **Data**: 2026-08-30 · **Escopo**: Incremento 1B
**Origem**: conflito entre FR-028/SR-015 do 1B e a revisão de 2026-08-27 da ADR-0010, decidido pelo
responsável pelo produto em 2026-08-30

## Contexto

A spec do 1B diz que a verificação de conector é executada pelo worker, "único componente autorizado
a resolver o valor de uma credencial, que a mantém apenas em memória durante a conexão" (FR-028,
SR-015).

O 1A.2 entregou o **oposto**. Pela revisão de 2026-08-27 da ADR-0010, o worker não alcança o
OpenBao: sem token, sem `BAO_ADDR`, sem cliente, sem rota de rede. Três testes de ausência
(`test_no_secret_read.py`, `test_no_db_access.py`, `test_package.py`) e uma regra de firewall no host
provam isso, e a validação por IP mostrou que a segmentação do Compose sozinha não bastava.

E o 1A.1 fixou, no outro lado da fronteira, que **a aplicação não tem caminho de leitura de valor de
segredo** — nem privado, nem comentado, nem "para uso futuro". Trocar segredo é rotação, nunca
leitura.

Verificar autenticação contra um conector exige, em algum ponto, o valor da credencial. As três
posições atuais não comportam isso, e a spec do 1B exige distinguir "falha de autenticação" de
"indisponível" (FR-029, SC-014).

## Opções consideradas

1. **Devolver ao worker um token de mínimo privilégio no cofre**, restrito a
   `secret/data/org/+/env/+/credential/*`.
2. **A aplicação resolve e injeta o valor no worker** pelo canal mTLS interno.
3. **Verificar sem credencial** — alcançabilidade, TLS e resposta, sem autenticar.

## Decisão

Adotar a opção 2: **a aplicação resolve o valor e o injeta no worker pelo canal mTLS interno**, com
uma exceção **extremamente restrita** à regra de não leitura.

O worker **continua sem alcançar o cofre**. A garantia por construção da ADR-0010 permanece intacta:
não há rota, token nem cliente. O que muda é que a aplicação ganha **um** caminho de leitura.

### Os seis guardas — nesta ordem, e todos antes de resolver

1. **RBAC** — o chamador tem `connector.check`.
2. **Tenant** — o conector pertence à organização ativa.
3. **Ambiente** — pertence ao ambiente ativo.
4. **Conector** — existe, está ativo e não foi arquivado.
5. **Credencial** — está referenciada pelo conector e é **do mesmo ambiente**.
6. **Allowlist de destino** — o endereço está entre os destinos que a instalação autoriza.

**Falhar qualquer uma impede a leitura.** A resolução acontece depois da sexta, nunca antes — e a
ordem importa: validar o destino só depois de já ter o segredo em memória seria tê-lo lido para
descobrir que não deveria.

### Os limites do valor resolvido

| Limite | Regra |
|---|---|
| Onde vive | Apenas em memória, pelo tempo da requisição |
| Onde NUNCA aparece | Log, resposta HTTP, trilha de auditoria, fila, banco, arquivo, métrica |
| Para onde vai | Somente ao worker, pelo canal mTLS interno |
| No worker | Usado durante a conexão e **descartado imediatamente** — nunca em atributo de instância, nunca em log, nunca de volta |
| Registro | Cada invocação gera evento de auditoria **sanitizado**: quem, qual conector, quando — nunca o valor |
| Superfície pública | Nenhuma rota HTTP obtém ou devolve o segredo |

### O que esta decisão NÃO autoriza

- **Nenhum segundo chamador.** `lib/connectors/secret-bridge.ts` é o caminho único, e um teste
  reprova qualquer outro módulo que o importe. O risco não é o caminho existir; é ele ganhar
  companhia.
- **Nenhuma leitura fora da verificação de conector.** Exportação, tela, relatório e assistente de IA
  continuam sem caminho nenhum.
- **Nenhum acesso do worker ao cofre.** A rota continua fechada, e os testes de ausência continuam
  valendo.
- **Nenhuma persistência.** O valor não entra em cache, memória compartilhada ou fila — nem "para
  evitar uma segunda leitura".

## Por que não as alternativas

**Opção 1** reabriria a rota worker→cofre que a ADR-0010 fechou **por construção**, e a razão de
fechá-la continua válida: uma política de cofre garante que o worker não lê valor **porque o cofre
recusa** — garantia por configuração, que depende de a política estar certa, continuar certa, e
ninguém a afrouxar numa madrugada de incidente. Sem rota, não há o que afrouxar. Trocar isso por
conveniência de implementação seria desfazer a decisão mais forte do 1A.2.

**Opção 3** perderia dois dos sete estados que SC-014 exige distinguir: falha de autenticação e
autorização insuficiente. O operador veria "indisponível" para um conector de pé cuja credencial
expirou — e iria investigar rede enquanto o problema é credencial. É o mesmo modo de falha que FR-034
proíbe para certificado.

## Trade-offs e impacto

**Segurança**: a aplicação passa a ter um caminho de leitura que não tinha. É uma perda real, e o
custo é assumido em troca de manter a garantia mais forte — a do worker — intacta. A mitigação não é
a boa intenção de quem escreve o código: é o caminho ser **único, nomeado, guardado por seis
validações e auditado em toda invocação**, com teste que reprova qualquer segundo chamador.

**Auditoria**: cada resolução gera evento. Numa investigação, "quem pediu o segredo, de qual conector
e quando" fica respondido — o que a ausência total de leitura não precisava responder, e agora
precisa.

**Operação**: o segredo atravessa a fronteira mTLS a cada verificação. O canal já é autenticado nos
dois sentidos, com identidade tomada do socket, e a verificação é disparada por ação humana neste
incremento — o volume é baixo por construção.

## Consequências

- Emenda ao **Princípio I da Constitution**, nomeando a exceção. Emenda aprovada é diferente de
  violação silenciosa, e a diferença mora no documento que governa.
- `lib/connectors/secret-bridge.ts` nasce com este texto no cabeçalho.
- A ação `connector.secret_access` entra na lista de permissão da trilha, com campos que descrevem a
  invocação e **nunca** o valor.
- Quando a execução contra equipamento chegar (Incremento 2), esta decisão precisa ser revisitada: lá
  o volume é outro, e a exceção desenhada para uma verificação sob demanda não se estende sozinha.

## Emenda (2026-09-02) — parâmetro `purpose` (ADR-0022)

O Incremento 3A estende **`lib/connectors/secret-bridge.ts`** com parâmetro `purpose`, mantendo **um
único módulo** e os mesmos limites de valor resolvido da decisão original:

| `purpose` | RBAC (guarda 1) | Uso |
|---|---|---|
| `connector_check` | `connector.check` | Verificação de conector (decisão original desta ADR) |
| `connector_sync` | `connector.sync` | Sync Nautobot somente-leitura (ADR-0022) |

Os guardas 2–6 permanecem na mesma ordem. Para `connector_sync`, aplicam-se também os guardas
adicionais da ADR-0022 (tipo Nautobot, GET remoto). Falhar qualquer guarda impede a leitura.

Esta emenda **não** autoriza segundo chamador, leitura em exportação ou tela, worker→cofre nem
persistência do valor.
