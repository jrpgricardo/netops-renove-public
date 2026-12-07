# ADR-0017 — Classificação dos estados de conector

**Status**: Aceita · **Data**: 2026-08-30 · **Escopo**: Incremento 1B
**Origem**: FR-029 e os edge cases da spec do 1B

## Contexto

FR-029 exige **sete estados distintos** para o resultado de uma verificação. A tentação, ao
implementar, é reduzi-los a "funcionou / não funcionou" e pôr o resto numa mensagem — o que
transformaria o painel numa luz de dois estados e devolveria ao operador a tarefa de adivinhar a
causa.

Cada estado existe porque pede uma **ação diferente**. Um estado que não muda o que se faz a seguir
não precisa existir; estes sete mudam.

## Decisão

| Estado | O que aconteceu | O que o operador faz |
|---|---|---|
| `disponivel` | Alcançou, cifrou, autenticou e a resposta faz sentido | Nada |
| `indisponivel` | Não alcançou o serviço | Verifica rota, filtro e se o serviço está de pé |
| `erro_tls` | Certificado inválido, expirado ou de autoridade desconhecida | Renova ou confia o certificado |
| `falha_autenticacao` | Alcançou, mas a credencial foi recusada | Rotaciona a credencial |
| `autorizacao_insuficiente` | Credencial válida, sem permissão para o que se pediu | Ajusta o perfil no sistema do cliente |
| `resposta_invalida` | Respondeu, mas com corpo ou versão que não se reconhece | Confere a versão do serviço |
| `tempo_limite` | Não respondeu dentro de 5 s | Investiga latência e carga |

### TLS prevalece sobre tempo limite

Quando a falha ocorre **no handshake** e o tempo limite estoura junto, o estado é `erro_tls`.

A causa acionável é o certificado. Reportar `tempo_limite` mandaria o operador investigar latência
enquanto o problema é a cadeia — e é o mesmo engano que FR-034 do 1A.2 proíbe para a fronteira
interna, onde a sondagem chegou a reportar certificado vencido como indisponibilidade.

### `resposta_invalida` é distinta de `indisponivel`

Um serviço que responde com corpo inesperado **está de pé**. Classificá-lo como indisponível mandaria
alguém investigar rede e firewall por um problema de versão ou de rota da API.

Quando a causa for versão incompatível, a **versão observada** entra no erro sanitizado: é o dado que
resolve o caso, e não é segredo.

### `autorizacao_insuficiente` é distinta de `falha_autenticacao`

A primeira diz "você é quem diz ser, mas não pode fazer isso"; a segunda, "você não é quem diz ser".
Uma pede ajuste de perfil no sistema do cliente, a outra pede rotação de credencial. Confundi-las
faria alguém rotacionar uma credencial que está perfeitamente boa.

## Consequências

- Os sete valores viram **domínio fechado no banco** (`CHECK`), e não texto livre: um oitavo estado
  exige migração, que é onde a discussão deve acontecer.
- Cada estado tem um **simulado próprio** nos testes. Produzi-los por injeção de erro no código
  provaria o `if`, não o comportamento diante do serviço.
- O rótulo de cada estado carrega a **ação sugerida** (FR-044). O painel não pode obrigar o operador
  a consultar esta tabela para saber o que fazer.
